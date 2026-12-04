use crate::dto::codec::PhotoDecryptionResult;
use crate::services::codec::photo;

#[tauri::command]
#[specta::specta]
pub fn decrypt_photo(file_path: String, uid: Option<String>, candidate_uids: Vec<String>) -> PhotoDecryptionResult {
    photo::decode_photo_file(&file_path, uid, candidate_uids)
}
