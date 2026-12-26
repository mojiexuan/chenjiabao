//! Capabilities are derived from registered descriptors. No second configuration,
//! environment lookups or string-based plugin discovery on the request path.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[repr(u8)]
pub enum Module {
    Comments = 1,
    Gallery = 2,
    Links = 4,
    Toolbox = 8,
}

impl Module {
    pub const ALL: [Self; 4] = [Self::Comments, Self::Gallery, Self::Links, Self::Toolbox];

    pub fn named(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|m| m.id() == id)
    }

    pub fn resource(name: &str) -> Option<Self> {
        match name {
            "comments" => Some(Self::Comments),
            "gallery" | "albums" | "photos" => Some(Self::Gallery),
            "links" => Some(Self::Links),
            "toolbox" | "tools" | "tool-categories" => Some(Self::Toolbox),
            _ => None,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            Self::Comments => "comments",
            Self::Gallery => "gallery",
            Self::Links => "links",
            Self::Toolbox => "toolbox",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Modules(u8);

impl Modules {
    pub const fn has(self, module: Module) -> bool {
        self.0 & module as u8 != 0
    }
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
        Module::resource(kind).is_none_or(|m| self.has(m))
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
