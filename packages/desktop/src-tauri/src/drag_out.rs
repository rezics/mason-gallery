use crate::{
    archive::parse_archive_uri,
    database::Database,
    server::{effective_policy, SharedPolicy},
    services::image_service::ImageService,
};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tauri::{Manager, WebviewWindow};
use tempfile::TempDir;

fn stage_entry(original: &Path, entry: &str) -> Result<(TempDir, PathBuf), String> {
    // Only use the leaf, never recreate archive paths in the temp directory.
    let name = entry.rsplit(['/', '\\']).next().unwrap_or_default();
    if name.is_empty() || matches!(name, "." | "..") || name.contains([':', '\0']) {
        return Err("Invalid archive image name".into());
    }
    let dir = tempfile::Builder::new()
        .prefix("mason-drag-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    let target = dir.path().join(name);
    fs::copy(original, &target).map_err(|e| e.to_string())?;
    Ok((dir, target))
}

#[tauri::command]
pub async fn drag_originals(window: WebviewWindow, sources: Vec<String>) -> Result<(), String> {
    if sources.is_empty() {
        return Err("No images selected".into());
    }
    let images = window.state::<Arc<ImageService>>();
    let db = window.state::<Arc<Database>>();
    let policy = window.state::<SharedPolicy>();
    let mut paths = Vec::new();
    let mut staged = Vec::new();
    for source in sources {
        let archive = if source.starts_with("archive:///") {
            let (path, entry) = parse_archive_uri(&source).map_err(|e| e.to_string())?;
            if db
                .get_source_by_path(&path)?
                .is_none_or(|s| s.kind != "archive")
            {
                return Err("Unknown archive".into());
            }
            Some(entry)
        } else {
            None
        };
        let original = images
            .resolve_original(&source, &effective_policy(&db, &policy, &source))
            .await?;
        if !original.path().is_file() {
            return Err("Missing image".into());
        }
        if let Some(entry) = archive {
            let (dir, path) = stage_entry(original.path(), &entry)?;
            staged.push(dir);
            paths.push(path);
        } else {
            paths.push(original.path().to_owned());
        }
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    let ui = window.clone();
    window
        .run_on_main_thread(move || {
            #[cfg(target_os = "linux")]
            let gtk = match ui.gtk_window() {
                Ok(w) => w,
                Err(e) => {
                    let _ = tx.send(Err(e.to_string()));
                    return;
                }
            };
            #[cfg(target_os = "linux")]
            let handle = &gtk;
            #[cfg(not(target_os = "linux"))]
            let handle = &ui;
            let files = Arc::new(staged);
            let result = drag::start_drag(
                handle,
                drag::DragItem::Files(paths),
                drag::Image::Raw(include_bytes!("../icons/32x32.png").to_vec()),
                move |result, _| {
                    // Some file managers start reading after the drop callback.
                    if !files.is_empty() && matches!(result, drag::DragResult::Dropped) {
                        let keep = files.clone();
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(Duration::from_secs(120)).await;
                            drop(keep);
                        });
                    }
                },
                drag::Options {
                    mode: drag::DragMode::Copy,
                    ..Default::default()
                },
            );
            let _ = tx.send(result.map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stage_preserves_leaf_and_contents_and_owns_only_the_copy() {
        let src = tempfile::NamedTempFile::new().unwrap();
        fs::write(src.path(), b"original bytes").unwrap();
        let (dir, path) = stage_entry(src.path(), "../sub\\风景 #1.JPG").unwrap();
        assert_eq!(path, dir.path().join("风景 #1.JPG"));
        assert_eq!(fs::read(&path).unwrap(), b"original bytes");
        drop(dir);
        assert!(!path.exists());
        assert!(src.path().exists());
        for invalid in ["", "..", "./", "C:bad.jpg", "a/.."] {
            assert!(stage_entry(src.path(), invalid).is_err());
        }
    }
}
