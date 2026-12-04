use std::fmt::Write;

use axum::http::StatusCode;
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use serde::Deserialize;

use super::SharedPhoto;
use super::workspace::{AlbumFiles, MobileWorkspace};

const STYLE: &str = include_str!("mobile.css");
const PAGE_SIZE: usize = 36;

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Sort {
    #[default]
    Newest,
    Oldest,
    Name,
    Size,
}

impl Sort {
    const OPTIONS: [(Self, &'static str, &'static str); 4] = [
        (Self::Newest, "newest", "最新拍摄"),
        (Self::Oldest, "oldest", "最早拍摄"),
        (Self::Name, "name", "文件名"),
        (Self::Size, "size", "文件大小"),
    ];

    fn key(self) -> &'static str {
        Self::OPTIONS.iter().find(|(value, _, _)| *value == self).unwrap().1
    }
}

#[derive(Deserialize)]
pub(super) struct GalleryQuery {
    uid: Option<usize>,
    album: Option<usize>,
    page: Option<usize>,
    q: Option<String>,
    sort: Option<Sort>,
    photo: Option<String>,
}

fn escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn document(title: &str, content: &str) -> String {
    format!(
        r#"<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{} · Momoria</title>
<style>{STYLE}</style>
</head>
<body><main>
<p class="brand">Momoria</p>
{content}
</main></body>
</html>"#,
        escape(title)
    )
}

pub(super) fn single_photo(base: &str, photo: &SharedPhoto) -> String {
    let name = escape(&photo.name);
    document(&photo.name, &photo_content(&name, &format!("{base}0")))
}

pub(super) async fn mobile(
    base: &str,
    workspace: &MobileWorkspace,
    query: &GalleryQuery,
) -> Result<String, StatusCode> {
    let account = query
        .uid
        .filter(|index| *index < workspace.accounts.len())
        .or(workspace.default_account);
    let visible = |album: &super::workspace::MobileAlbum| album.is_visible(account);
    let selected = if let Some(index) = query.album {
        Some((
            index,
            workspace
                .albums
                .get(index)
                .filter(|album| visible(album))
                .ok_or(StatusCode::NOT_FOUND)?,
        ))
    } else {
        workspace
            .albums
            .iter()
            .enumerate()
            .find(|(_, album)| account.is_some() && album.account == account)
            .or_else(|| workspace.albums.iter().enumerate().find(|(_, album)| visible(album)))
    };

    let navigation = navigation(base, workspace, account, selected.map(|(index, _)| index));
    let Some((album_index, album)) = selected else {
        return Ok(document(
            &workspace.title,
            &format!("{navigation}<p class=\"empty\">当前工作区没有可浏览的相册。</p>"),
        ));
    };
    let photos = album.files(query.photo.is_none()).await?;
    let browse = Browse {
        base,
        account,
        album: album_index,
        search: query.q.as_deref().unwrap_or("").trim(),
        sort: query.sort.unwrap_or_default(),
    };
    let ids = browse.photo_ids(&photos);

    if let Some(id) = &query.photo {
        let position = ids.iter().position(|item| *item == id).ok_or(StatusCode::NOT_FOUND)?;
        return Ok(browse.photo(&photos, &ids, position));
    }

    let gallery = browse.gallery(&album.title, &photos, &ids, query.page.unwrap_or(1));
    Ok(document(&album.title, &format!("{navigation}{gallery}")))
}

fn navigation(base: &str, workspace: &MobileWorkspace, account: Option<usize>, album: Option<usize>) -> String {
    let mut html = String::from(r#"<details class="library"><summary>浏览相册</summary>"#);
    if !workspace.accounts.is_empty() {
        html.push_str(r#"<div class="account-list" aria-label="切换账号">"#);
        for (index, name) in workspace.accounts.iter().enumerate() {
            let current = if Some(index) == account {
                r#" aria-current="true""#
            } else {
                ""
            };
            let _ = write!(html, r#"<a href="{base}?uid={index}"{current}>{}</a>"#, escape(name));
        }
        html.push_str("</div>");
    }

    for group in ["账号相册", "全局相册", "备份与维护"] {
        let mut albums = workspace
            .albums
            .iter()
            .enumerate()
            .filter(|(_, item)| item.is_visible(account) && item.group == group)
            .peekable();
        if albums.peek().is_none() {
            continue;
        }
        let _ = write!(html, r#"<section class="album-group"><h2>{group}</h2><div>"#);
        for (index, item) in albums {
            let current = if Some(index) == album {
                r#" aria-current="page""#
            } else {
                ""
            };
            let uid = account.map(|uid| format!("uid={uid}&amp;")).unwrap_or_default();
            let _ = write!(
                html,
                r#"<a href="{base}?{uid}album={index}"{current}>{}</a>"#,
                escape(&item.title)
            );
        }
        html.push_str("</div></section>");
    }
    html.push_str("</details>");
    html
}

struct Browse<'a> {
    base: &'a str,
    account: Option<usize>,
    album: usize,
    search: &'a str,
    sort: Sort,
}

impl Browse<'_> {
    fn photo_ids<'files>(&self, files: &'files AlbumFiles) -> Vec<&'files str> {
        let search = self.search.to_lowercase();
        let mut ids: Vec<_> = files
            .order
            .iter()
            .filter(|id| search.is_empty() || files.photos[*id].photo.name.to_lowercase().contains(&search))
            .map(String::as_str)
            .collect();
        if self.sort != Sort::Newest {
            ids.sort_by(|a, b| {
                let a = &files.photos[*a];
                let b = &files.photos[*b];
                match self.sort {
                    Sort::Newest => b.modified.total_cmp(&a.modified),
                    Sort::Oldest => a.modified.total_cmp(&b.modified),
                    Sort::Name => a.photo.name.cmp(&b.photo.name),
                    Sort::Size => b.size.total_cmp(&a.size),
                }
            });
        }
        ids
    }

    fn link(&self, page: usize, photo: Option<&str>) -> String {
        let uid = self.account.map(|uid| format!("uid={uid}&amp;")).unwrap_or_default();
        let search = utf8_percent_encode(self.search, NON_ALPHANUMERIC);
        let photo = photo.map(|id| format!("&amp;photo={id}")).unwrap_or_default();
        format!(
            "{}?{uid}album={}&amp;q={search}&amp;sort={}&amp;page={page}{photo}",
            self.base,
            self.album,
            self.sort.key(),
        )
    }

    fn asset(&self, id: &str) -> String {
        format!("{}album/{}/{id}", self.base, self.album)
    }

    fn gallery(&self, title: &str, files: &AlbumFiles, ids: &[&str], page: usize) -> String {
        let title = escape(title);
        let total_pages = ids.len().div_ceil(PAGE_SIZE).max(1);
        let page = page.clamp(1, total_pages);
        let mut html = format!(
            r#"<header><h1>{title}</h1><p class="meta">{} 张照片</p></header>"#,
            ids.len()
        );
        let _ = write!(
            html,
            r#"<form class="filters" action="{}" method="get"><input type="hidden" name="album" value="{}">"#,
            self.base, self.album,
        );
        if let Some(uid) = self.account {
            let _ = write!(html, r#"<input type="hidden" name="uid" value="{uid}">"#);
        }
        let _ = write!(
            html,
            r#"<input type="search" name="q" value="{}" aria-label="搜索当前相册" placeholder="搜索当前相册"><select name="sort" aria-label="排序方式">"#,
            escape(self.search)
        );
        for (sort, key, label) in Sort::OPTIONS {
            let selected = if sort == self.sort { " selected" } else { "" };
            let _ = write!(html, r#"<option value="{key}"{selected}>{label}</option>"#);
        }
        html.push_str(r#"</select><button type="submit">应用</button></form>"#);
        if ids.is_empty() {
            html.push_str(r#"<p class="empty">没有符合条件的照片。</p>"#);
            return html;
        }

        html.push_str(r#"<ul class="gallery">"#);
        for id in ids.iter().skip((page - 1) * PAGE_SIZE).take(PAGE_SIZE) {
            let name = escape(&files.photos[*id].photo.name);
            let link = self.link(page, Some(id));
            let asset = self.asset(id);
            let _ = write!(
                html,
                r#"<li><a href="{link}"><img src="{asset}/thumb" loading="lazy" alt=""><span>{name}</span></a></li>"#,
            );
        }
        html.push_str("</ul>");
        if total_pages > 1 {
            html.push_str(r#"<nav aria-label="相册分页">"#);
            if page > 1 {
                let _ = write!(html, r#"<a href="{}">上一页</a>"#, self.link(page - 1, None));
            }
            let _ = write!(html, r#"<span class="meta">{page} / {total_pages}</span>"#);
            if page < total_pages {
                let _ = write!(html, r#"<a href="{}">下一页</a>"#, self.link(page + 1, None));
            }
            html.push_str("</nav>");
        }
        html
    }

    fn photo(&self, files: &AlbumFiles, ids: &[&str], position: usize) -> String {
        let id = ids[position];
        let photo = &files.photos[id].photo;
        let mut html = format!(
            r#"<a class="back" href="{}">← 返回相册</a>"#,
            self.link(position / PAGE_SIZE + 1, None),
        );
        html.push_str(&photo_content(&escape(&photo.name), &self.asset(id)));
        if ids.len() > 1 {
            html.push_str(r#"<nav aria-label="切换照片">"#);
            if let Some(previous) = position.checked_sub(1) {
                let _ = write!(
                    html,
                    r#"<a href="{}">上一张</a>"#,
                    self.link(previous / PAGE_SIZE + 1, Some(ids[previous]))
                );
            }
            let _ = write!(html, r#"<span class="meta">{} / {}</span>"#, position + 1, ids.len());
            if let Some(next) = ids.get(position + 1) {
                let _ = write!(
                    html,
                    r#"<a href="{}">下一张</a>"#,
                    self.link((position + 1) / PAGE_SIZE + 1, Some(next))
                );
            }
            html.push_str("</nav>");
        }
        document(&photo.name, &html)
    }
}

fn photo_content(name: &str, asset: &str) -> String {
    format!(
        r#"<header><h1>{name}</h1></header>
<figure><img src="{asset}/preview" alt="{name}"></figure>
<a class="download" href="{asset}/download" download>下载原图</a>"#,
    )
}
