//! In-process notifications for committed writes. No request body, token or email
//! is exposed. Handlers are synchronous so a subsequent read sees invalidation.
use super::{Chain, Handler};
use crate::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Event<'a> {
    AdminChanged {
        resource: &'a str,
        id: Option<i32>,
    },
    CommentCreated {
        post_id: i32,
        id: i32,
        approved: bool,
    },
    LinkSubmitted,
}

#[derive(Debug, Clone, Copy)]
pub enum Topic {
    AdminChanged,
    CommentCreated,
    LinkSubmitted,
}

impl Event<'_> {
    fn topic(&self) -> Topic {
        match self {
            Self::AdminChanged { .. } => Topic::AdminChanged,
            Self::CommentCreated { .. } => Topic::CommentCreated,
            Self::LinkSubmitted => Topic::LinkSubmitted,
        }
    }
}

pub type Listener = fn(&AppState, Event<'_>);

#[derive(Default)]
pub(super) struct Bus {
    admin: Chain<Listener>,
    comments: Chain<Listener>,
    links: Chain<Listener>,
}

impl Bus {
    pub(super) fn subscribe(&mut self, topic: Topic, listener: Handler<Listener>) {
        match topic {
            Topic::AdminChanged => &mut self.admin,
            Topic::CommentCreated => &mut self.comments,
            Topic::LinkSubmitted => &mut self.links,
        }
        .insert(listener);
    }

    pub(super) fn publish(&self, state: &AppState, event: Event<'_>) {
        let listeners = match event.topic() {
            Topic::AdminChanged => &self.admin,
            Topic::CommentCreated => &self.comments,
            Topic::LinkSubmitted => &self.links,
        };
        for handler in listeners.iter() {
            // A notification failure must not turn a committed write into a retry.
            handler.invoke(|listener| listener(state, event));
        }
    }
}
