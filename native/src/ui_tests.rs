// Drive the production Rune tree and poll loop. Only the private pipe is simulated.
use super::*;
use rune::{Env, Runtime};
use std::sync::mpsc::{Receiver, SyncSender};

struct Desk {
    ui: Runtime<State>,
    requests: Receiver<Value>,
    answers: SyncSender<Result<Value, String>>,
}

impl Desk {
    fn new(size: (f32, f32)) -> Self {
        let (engine, requests, answers) = engine::test_pipe();
        let mut ui = Runtime::new(
            State {
                engine: Some(engine),
                ..Default::default()
            },
            view::view,
            size,
            Env::new(false, 1.0),
        );
        ui.frame(0.0);
        Self {
            ui,
            requests,
            answers,
        }
    }

    fn reply(&mut self, op: &str, answer: Result<Value, String>) -> Value {
        let input = self.requests.try_recv().unwrap();
        assert_eq!(input["op"], op);
        self.answers.try_send(answer).unwrap();
        self.ui.update(|s, tx| {
            poll(s, 0.0, tx);
        });
        self.ui.frame(0.016);
        input
    }

    fn select(&mut self) {
        self.ui.click("search");
        self.reply(
            "search",
            Ok(json!({"rows":[{
            "resultId":"hit","archiveId":"box","archiveName":"Practice",
            "indexRevision":"rev","id":7,"subject":"Invoice","fromText":"Alice",
            "snippet":"Fictional","messageFilename":"invoice.eml"
        }],"capped":false,"skipped":0})),
        );
        self.ui.click("result-hit");
    }
}

fn message() -> Value {
    json!({"archiveId":"box","indexRevision":"rev","id":7,"archiveName":"Practice",
    "subject":"Invoice","fromText":"Alice","toText":"Bob","ccText":"",
    "text":"Fictional","truncated":false,"attachments":[
        {"id":3,"filename":"invoice.pdf","suggestedFilename":"invoice.pdf","sizeEstimate":100}
    ]})
}

#[test]
fn clear_hidden_filters_keeps_scope_and_query_and_reruns_search() {
    for size in [(1060., 670.), (1320., 830.)] {
        let mut desk = Desk::new(size);
        desk.ui.click_by_role("button", "Show filters");
        desk.ui.update(|s, _| {
            s.query.text = "invoice".into();
            s.archive = Some("box".into());
            s.sender.text = "Alice".into();
            s.after.text = "2026-01-01".into();
            s.before.text = "2026-02-01".into();
            s.has_attachments = true;
            s.prefer_attachments = true;
        });
        desk.ui.frame(0.016);
        desk.ui.click_by_role("button", "Hide filters");
        desk.ui.frame(0.016);
        desk.ui.click_by_role("button", "Clear filters");
        let request = desk.reply("search", Ok(json!({"rows":[],"capped":false,"skipped":0})));
        assert_eq!(
            request,
            json!({"op":"search","text":"invoice","archiveId":"box","sender":"","dateFrom":"","dateTo":"","hasAttachments":false,"preferAttachments":false})
        );
        assert!(desk.ui.state.searched);
        assert!(desk.ui.find("clear-filters").is_none());
    }
}

#[test]
fn preview_is_bound_to_the_selected_archive_revision_and_message() {
    for key in ["archiveId", "indexRevision", "id"] {
        let mut desk = Desk::new((1060., 670.));
        desk.select();
        let mut data = message();
        data[key] = if key == "id" {
            json!(9)
        } else {
            json!("changed")
        };
        desk.reply("preview", Ok(data));
        assert!(desk.ui.state.preview.is_none() && desk.ui.state.selected.is_none());
        assert!(desk.ui.state.error.contains("Search again"));
    }
}

#[test]
fn preview_exposes_the_attachment_and_cancel_never_exports() {
    let mut desk = Desk::new((1320., 830.));
    desk.select();
    assert_eq!(
        desk.reply("preview", Ok(message())),
        json!({"op":"preview","archiveId":"box","messageId":7,"indexRevision":"rev"})
    );
    desk.ui.click_by_role("button", "Recover invoice.pdf");
    assert!(desk.ui.state.chooser);
    desk.ui
        .update(|s, _| s.with_path(Ok(None), |_, _| panic!("cancelled")));
    assert!(desk.ui.state.ready());
    assert!(desk.requests.try_recv().is_err());
}

#[test]
fn background_refresh_preserves_recovery_feedback() {
    for result in [
        Ok(json!({"path":"invoice.pdf"})),
        Err("Destination exists".into()),
    ] {
        let mut desk = Desk::new((1060., 670.));
        desk.ui
            .update(|s, _| s.request(Pending::Recover, json!({"op":"recover"})));
        desk.reply("recover", result);
        let feedback = |s: &State| (s.notice.clone(), s.error.clone());
        let expected = feedback(&desk.ui.state);
        assert!(!expected.0.is_empty() || !expected.1.is_empty());
        desk.ui.update(|s, _| s.list());
        desk.reply("archives",Ok(json!([{"id":"box","name":"Practice","status":"indexing","messageCount":0,"attachmentCount":0,"indexSizeBytes":0,"needsReindex":false}])));
        assert!(desk.ui.find("cancel-import").is_some());
        assert_eq!(feedback(&desk.ui.state), expected);
        desk.reply("archives", Ok(json!([])));
        assert_eq!(feedback(&desk.ui.state), expected);
    }
}

fn ready_archive() -> Value {
    json!([{"id":"box","name":"Practice","status":"ready","messageCount":1,"attachmentCount":1,"indexSizeBytes":123,"needsReindex":false}])
}

#[test]
fn remove_can_be_cancelled_without_touching_the_catalogue() {
    let mut desk = Desk::new((1060., 670.));
    desk.ui.update(|s, _| s.list());
    desk.reply("archives", Ok(ready_archive()));
    desk.ui.click("archive-box");
    desk.reply("search", Ok(json!({"rows":[],"capped":false,"skipped":0})));
    desk.ui.click("remove");
    desk.ui.frame(0.016);
    desk.ui.click("cancel-remove");
    assert!(!desk.ui.state.remove_confirm);
    assert!(desk.requests.try_recv().is_err());
}

#[test]
fn access_needs_both_a_ready_archive_and_acknowledgement() {
    let mut desk = Desk::new((1320., 830.));
    desk.ui.update(|s, _| s.list());
    desk.reply("archives", Ok(ready_archive()));
    desk.ui.click("agent-access");
    desk.reply(
        "access",
        Ok(json!({"enabled":false,"archiveIds":[],"exportDirectories":[]})),
    );
    desk.ui.click("grant-box");
    desk.ui.frame(0.016);
    let _ = desk.ui.try_click("grant");
    assert!(!desk.ui.state.chooser);
    desk.ui.click("sharing");
    desk.ui.frame(0.016);
    desk.ui.click("grant");
    assert!(desk.ui.state.chooser);
    assert!(desk.requests.try_recv().is_err());
}

#[test]
fn long_queries_are_never_silently_shortened() {
    let mut desk = Desk::new((1060., 670.));
    desk.ui.update(|s, _| s.query.text = "à".repeat(501));
    desk.ui.click("search");
    assert!(desk.ui.state.error.contains("500"));
    assert!(desk.requests.try_recv().is_err());
}

#[test]
fn engine_disconnect_stops_requests() {
    let mut desk = Desk::new((1060., 670.));
    desk.ui.click("search");
    drop(desk.answers);
    desk.ui.update(|s, tx| {
        poll(s, 0.0, tx);
    });
    assert!(!desk.ui.state.ready());
    assert!(desk.ui.state.error.contains("Reopen"));
}

#[test]
fn recovery_art_yields_to_the_selected_message() {
    for size in [(1060., 670.), (1320., 830.)] {
        let mut desk = Desk::new(size);
        assert!(desk.ui.find("guide-art").is_some());
        desk.select();
        desk.reply("preview", Ok(message()));
        assert!(desk.ui.find("guide-art").is_none());
        assert!(desk.ui.find("attachment-mark").is_some());
        desk.ui
            .update(|s, _| s.request(Pending::Recover, json!({"op":"recover"})));
        desk.reply("recover", Ok(json!({"path":"invoice.pdf"})));
        assert!(desk.ui.find("copy-mark").is_some());
    }
}
