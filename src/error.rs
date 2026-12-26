use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

pub type Result<T> = std::result::Result<T, Error>;
#[derive(Clone, Debug)]
pub struct Error {
    pub status: StatusCode,
    pub message: String,
}
impl Error {
    pub fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
        }
    }
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, message)
    }
    pub fn not_found() -> Self {
        Self::new(StatusCode::NOT_FOUND, "页面不存在")
    }
    pub fn internal() -> Self {
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "服务暂时不可用，请稍后重试",
        )
    }
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for Error {}
impl From<sqlx::Error> for Error {
    fn from(error: sqlx::Error) -> Self {
        match &error {
            sqlx::Error::RowNotFound => Self::not_found(),
            sqlx::Error::Database(e) if e.is_unique_violation() => {
                Self::new(StatusCode::CONFLICT, "记录已存在，检查名称或链接后重试")
            }
            sqlx::Error::Database(e) if e.is_foreign_key_violation() => {
                Self::bad_request("关联记录不存在或仍在使用")
            }
            sqlx::Error::Database(e) if e.code().is_some_and(|c| c.starts_with("22")) => {
                Self::bad_request("请检查输入格式和长度")
            }
            _ => {
                tracing::error!(kind=?std::mem::discriminant(&error),db_code=?error.as_database_error().and_then(|e| e.code()),"数据库请求失败");
                Self::internal()
            }
        }
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.status,Json(json!({"statusCode":self.status.as_u16(),"statusMessage":self.message,"message":self.message}))).into_response()
    }
}
