pub mod crypto;
pub mod photo;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum CodecError {
    #[error("Base64 解码失败")]
    Base64,
    #[error("密文长度不是 16 字节的整数倍")]
    NotBlockAligned,
    #[error("图片不包含游戏隐藏参数")]
    NoPayload,
    #[error("解密密钥不匹配（UID 错误或数据已损坏）")]
    WrongKey,
    #[error("已解密照片数据，但参数格式为未适配的新版本")]
    UnsupportedFormat,
}
