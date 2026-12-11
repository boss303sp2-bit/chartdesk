// Hide the extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Mutex;
use tauri::Manager;
use tauri_plugin_shell::{process::CommandChild, ShellExt};

// The Schwab helper ships inside the app and starts with it. It quits by itself when the app closes.
struct Helper(Mutex<Option<CommandChild>>);

// Install a newer build: download the installer from this project's GitHub releases, close the app,
// run the installer silently, then start the app again. Runs in a hidden PowerShell window.
#[tauri::command]
fn install_update(url: String) -> Result<(), String> {
    const OK: &str = "https://github.com/boss303sp2-bit/chartdesk/releases/download/";
    if !url.starts_with(OK) || url.contains('\'') || url.contains('"') || !url.ends_with(".exe") {
        return Err("unexpected update address".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?.display().to_string().replace('\'', "''");
        let pid = std::process::id();
        let script = format!(
            "$ErrorActionPreference='Stop'; $f=Join-Path $env:TEMP 'ChartDesk-update.exe'; \
             Invoke-WebRequest -Uri '{url}' -OutFile $f -UseBasicParsing; \
             Stop-Process -Id {pid} -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1; \
             Start-Process -FilePath $f -ArgumentList '/S' -Wait; Start-Process -FilePath '{exe}'"
        );
        std::process::Command::new("powershell")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-Command", &script])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![install_update])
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
