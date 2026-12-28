//! Water rule v1. No database, network, clock, or UI dependencies.
use chrono::{DateTime, FixedOffset, NaiveDate};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const GOAL: i64 = 8;
pub fn reward(cup: i64) -> Option<(i64, i64)> {
    match cup {
        1..GOAL => Some((5, 5)),
        GOAL => Some((15, 5)),
        _ => None,
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Event {
    pub id: Uuid,
    pub day: NaiveDate,
    pub at: DateTime<FixedOffset>,
    pub action: Action,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Drink,
    Undo(Uuid),
    Present { skip: bool },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Gift {
    pub grant: Uuid,
    pub day: NaiveDate,
    pub skipped: Option<bool>,
}

#[derive(Default, Debug, Serialize, Deserialize)]
pub struct Day {
    pub active: Vec<Uuid>,
}
impl Day {
    // Replay once per distinct event in server order. A second undo of the same
    // drink has no effect, even if another drink arrived in the meantime.
    pub fn apply(&mut self, event: &Event, gift: &mut Option<Gift>) {
        match event.action {
            Action::Drink => {
                self.active.push(event.id);
                if self.count() == GOAL && gift.is_none() {
                    *gift = Some(Gift {
                        grant: event.id,
                        day: event.day,
                        skipped: None,
                    });
                }
            }
            Action::Undo(target) => self.active.retain(|id| *id != target),
            Action::Present { skip } => {
                if let Some(g) = gift {
                    g.skipped.get_or_insert(skip);
                }
            }
        }
    }
    pub fn count(&self) -> i64 {
        self.active.len() as i64
    }
    pub fn totals(&self) -> (i64, i64) {
        (1..=self.count().min(GOAL))
            .filter_map(reward)
            .fold((0, 0), |(life, health), (l, h)| (life + l, health + h))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn undo_does_not_remove_a_later_drink_or_erase_the_first_gift() {
        let mut d = Day::default();
        let mut gift = None;
        let mut e = Event {
            id: Uuid::new_v4(),
            day: "2026-12-28".parse().unwrap(),
            at: "2026-12-28T08:00:00+08:00".parse().unwrap(),
            action: Action::Drink,
        };
        for _ in 0..9 {
            e.id = Uuid::new_v4();
            d.apply(&e, &mut gift);
        }
        let eighth = gift.as_ref().unwrap().grant;
        e.action = Action::Undo(eighth);
        for _ in 0..2 {
            e.id = Uuid::new_v4();
            d.apply(&e, &mut gift);
        }
        assert_eq!(d.count(), 8);
        assert_eq!(d.totals(), (50, 40));
        assert_eq!(gift.unwrap().grant, eighth);
    }
}
