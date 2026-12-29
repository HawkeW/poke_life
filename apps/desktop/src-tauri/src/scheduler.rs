use crate::store::Store;
use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Reminder {
    Water,
    Rest,
}

impl Reminder {
    pub fn key(self) -> &'static str {
        match self {
            Self::Water => "reminders",
            Self::Rest => "rest_reminders",
        }
    }
    fn interval(self) -> i64 {
        match self {
            Self::Water => 60 * 60,
            Self::Rest => 45 * 60,
        }
    }
}

#[derive(Default)]
pub struct Schedule {
    water: Option<i64>,
    rest: Option<i64>,
    observed: Option<i64>,
}

impl Schedule {
    fn take_active_due(&mut self, now: i64, active: bool) -> Option<Reminder> {
        if !active || self.observed.is_some_and(|last| now - last > 120) {
            self.postpone(Reminder::Rest, now, Reminder::Rest.interval());
        }
        self.observed = Some(now);
        if active {
            self.take_due(now)
        } else {
            None
        }
    }
    fn due(&mut self, kind: Reminder) -> &mut Option<i64> {
        match kind {
            Reminder::Water => &mut self.water,
            Reminder::Rest => &mut self.rest,
        }
    }
    fn set(&mut self, kind: Reminder, enabled: bool, now: i64) {
        *self.due(kind) = enabled.then_some(now + kind.interval())
    }
    fn postpone(&mut self, kind: Reminder, now: i64, delay: i64) {
        if let Some(next) = self.due(kind) {
            *next = now + delay;
        }
    }
    // One bubble per check. After sleep, missed intervals never pile up.
    fn take_due(&mut self, now: i64) -> Option<Reminder> {
        let mut first = None;
        for kind in [Reminder::Water, Reminder::Rest] {
            if self.due(kind).is_some_and(|next| next <= now) {
                if first.is_none() {
                    self.set(kind, true, now);
                    first = Some(kind)
                } else {
                    self.postpone(kind, now, 600);
                }
            }
        }
        first
    }
}

pub type Timer = Mutex<Schedule>;

pub fn enable(app: &AppHandle, kind: Reminder, enabled: bool) -> crate::store::Result<()> {
    app.state::<Store>()
        .set_device(kind.key(), json!(enabled))?;
    app.state::<Timer>().lock().map_err(|e| e.to_string())?.set(
        kind,
        enabled,
        Local::now().timestamp(),
    );
    if !enabled {
        let _ = app.emit_to("pet", "cancel-reminder", kind);
    }
    if kind == Reminder::Rest {
        let _ = app.emit("exercise-preferences", enabled);
    }
    Ok(())
}

pub fn remote_drink(app: &AppHandle, at: i64) {
    if let Ok(mut schedule) = app.state::<Timer>().lock() {
        let now = Local::now().timestamp();
        if let Some(next) = schedule.water.as_mut() {
            *next = (*next).max(at.min(now) + Reminder::Water.interval());
        }
    }
}
pub fn recorded(app: &AppHandle, kind: Reminder) {
    if let Ok(mut schedule) = app.state::<Timer>().lock() {
        schedule.postpone(kind, Local::now().timestamp(), kind.interval());
    }
}

#[tauri::command]
pub fn snooze(timer: tauri::State<Timer>, kind: Reminder) -> crate::store::Result<()> {
    timer
        .lock()
        .map_err(|e| e.to_string())?
        .postpone(kind, Local::now().timestamp(), 600);
    Ok(())
}

#[tauri::command]
pub fn rest_started(app: AppHandle) {
    recorded(&app, Reminder::Rest);
    let _ = app.emit("cancel-reminder", Reminder::Rest);
}

pub fn start(app: &AppHandle) -> crate::store::Result<()> {
    let mut schedule = Schedule::default();
    for kind in [Reminder::Water, Reminder::Rest] {
        let value = app.state::<Store>().device(kind.key())?;
        let enabled = if kind == Reminder::Rest {
            value != Some(json!(false))
        } else {
            value == Some(json!(true))
        };
        schedule.set(kind, enabled, Local::now().timestamp());
    }
    app.manage(Timer::new(schedule));
    let mut previous = app.state::<Store>().cli_revision()?;
    let observer = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let Ok(marker) = observer.state::<Store>().cli_revision() else {
            continue;
        };
        if marker.0 != previous.0 {
            crate::sync::wake(&observer);
            let _ = observer.emit_to("room", "tasks-changed", marker.0);
            if marker.1 > previous.1 {
                let _ = observer.emit_to("pet", "task-completed", ());
            }
            previous = marker;
        }
    });
    let handle = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(60));
        let now = Local::now();
        let active = ["pet", "room"].iter().any(|name| {
            handle
                .get_webview_window(name)
                .is_some_and(|w| w.is_visible().unwrap_or(false))
        });
        let due = handle
            .state::<Timer>()
            .lock()
            .ok()
            .and_then(|mut s| s.take_active_due(now.timestamp(), active));
        let Some(kind) = due else { continue };
        let Some(pet) = handle.get_webview_window("pet") else {
            continue;
        };
        if kind == Reminder::Water && !pet.is_visible().unwrap_or(false) {
            continue;
        }
        if kind == Reminder::Water {
            let Ok(cups) = handle.state::<Store>().cups(now.date_naive()) else {
                continue;
            };
            if cups >= 8 {
                continue;
            }
        }
        let target = if kind == Reminder::Rest
            && handle
                .get_webview_window("room")
                .is_some_and(|w| w.is_visible().unwrap_or(false))
        {
            "room"
        } else {
            "pet"
        };
        let _ = handle.emit_to(target, "companion-reminder", kind);
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{Reminder::*, Schedule};
    #[test]
    fn hidden_or_sleeping_time_does_not_accumulate_rest_invites() {
        let mut s = Schedule::default();
        s.set(Rest, true, 0);
        assert_eq!(s.take_active_due(2700, false), None);
        assert_eq!(s.take_active_due(2701, true), None);
        assert_eq!(s.take_active_due(5400, true), None);
        for now in (5460..=8100).step_by(60) {
            let due = s.take_active_due(now, true);
            assert_eq!(due, if now == 8100 { Some(Rest) } else { None });
        }
    }
    #[test]
    fn each_action_resets_only_its_own_enabled_interval() {
        let mut s = Schedule::default();
        s.postpone(Water, 0, 10);
        assert_eq!(s.take_due(5000), None);
        s.set(Water, true, 0);
        s.set(Rest, true, 0);
        s.postpone(Water, 3000, Water.interval());
        assert_eq!(s.take_due(3000), Some(Rest));
        assert_eq!(s.take_due(3600), None);
        assert_eq!(s.take_due(5700), Some(Rest));
        assert_eq!(s.take_due(6600), Some(Water));
    }
    #[test]
    fn snooze_disable_and_resume_do_not_create_a_burst() {
        let mut s = Schedule::default();
        s.set(Water, true, 0);
        s.set(Rest, true, 0);
        assert_eq!(s.take_due(7200), Some(Water));
        assert_eq!(s.take_due(7201), None);
        s.postpone(Water, 7205, 600);
        s.set(Rest, false, 7206);
        assert_eq!(s.take_due(7804), None);
        assert_eq!(s.take_due(7805), Some(Water));
        assert_eq!(s.take_due(7806), None);
    }
}
