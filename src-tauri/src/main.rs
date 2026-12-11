// Hide the extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Mutex;
use tauri::Manager;
use tauri_plugin_shell::{process::CommandChild, ShellExt};

// The Schwab helper ships inside the app and starts with it. It quits by itself when the app closes.
struct Helper(Mutex<Option<CommandChild>>);

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let pid = std::process::id().to_string();
            let child = match app.shell().sidecar("chartdesk-helper") {
                Ok(cmd) => match cmd.args(["--parent-pid", pid.as_str()]).spawn() {
                    Ok((mut rx, child)) => {
                        // keep reading its output so the helper never blocks on a full pipe
                        tauri::async_runtime::spawn(async move { while rx.recv().await.is_some() {} });
                        Some(child)
                    }
                    Err(e) => { eprintln!("could not start the helper: {e}"); None }
                },
                Err(e) => { eprintln!("helper not bundled: {e}"); None }
            };
            app.manage(Helper(Mutex::new(child)));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building ChartDesk");
    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(child) = handle.state::<Helper>().0.lock().unwrap().take() {
                let _ = child.kill();
            }
        }
    });
}
