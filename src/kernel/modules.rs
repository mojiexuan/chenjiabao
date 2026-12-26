//! Capabilities are derived from registered descriptors. No second configuration,
//! environment lookups or string-based plugin discovery on the request path.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Module {
    Comments = 1,
    Gallery = 2,
    Links = 4,
    Toolbox = 8,
}

impl Module {
    pub const fn id(self) -> &'static str {
        match self {
            Self::Comments => "comments",
            Self::Gallery => "gallery",
            Self::Links => "links",
            Self::Toolbox => "toolbox",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Modules(u8);

impl Modules {
    pub(super) fn from_active(active: impl Iterator<Item = Module>) -> Self {
        Self(active.fold(0, |mask, m| mask | m as u8))
    }

    pub const fn comments(self) -> bool {
        self.0 & Module::Comments as u8 != 0
    }

    pub const fn gallery(self) -> bool {
        self.0 & Module::Gallery as u8 != 0
    }

    pub const fn links(self) -> bool {
        self.0 & Module::Links as u8 != 0
    }

    pub const fn toolbox(self) -> bool {
        self.0 & Module::Toolbox as u8 != 0
    }

    // Shared admin dispatchers also accept nested resources and bulk requests.
    pub fn admin_enabled(self, kind: &str) -> bool {
        match kind {
            "comments" => self.comments(),
            "gallery" | "albums" | "photos" => self.gallery(),
            "links" => self.links(),
            "toolbox" | "tools" | "tool-categories" => self.toolbox(),
            _ => true,
        }
    }

    pub fn setting_enabled(self, key: &str) -> bool {
        match key {
            "commentsEnabled" | "commentsRequireApproval" => self.comments(),
            "linkApplyEnabled" => self.links(),
            "notifyEmail" => self.comments() || self.links(),
            _ => true,
        }
    }
}
