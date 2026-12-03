use super::{Screenshot, ScreenshotError};
use tauri::{Runtime, WebviewWindow};

/// Linux-specific screenshot implementation using WebKitGTK's snapshot API.
///
/// WebKit renders only the visible region directly into a Cairo surface. This
/// avoids traversing or rasterizing offscreen DOM content in JavaScript.
pub fn capture_viewport<R: Runtime>(
    window: &WebviewWindow<R>,
) -> Result<Screenshot, ScreenshotError> {
    #[cfg(target_os = "linux")]
    {
        use std::sync::mpsc;
        use std::time::Duration;
        use webkit2gtk::{gio, SnapshotOptions, SnapshotRegion, WebViewExt};

        let (tx, rx) = mpsc::channel::<Result<Screenshot, ScreenshotError>>();

        window
            .with_webview(move |platform_webview| {
                let webview = platform_webview.inner();

                webview.snapshot(
                    SnapshotRegion::Visible,
                    SnapshotOptions::NONE,
                    None::<&gio::Cancellable>,
                    move |result| {
                        let screenshot = result
                            .map_err(|error| {
                                ScreenshotError::CaptureFailed(format!(
                                    "WebKitGTK snapshot failed: {error}"
                                ))
                            })
                            .and_then(encode_png);

                        let _ = tx.send(screenshot);
                    },
                );
            })
            .map_err(|error| {
                ScreenshotError::CaptureFailed(format!("Failed to access webview: {error}"))
            })?;

        rx.recv_timeout(Duration::from_secs(10))
            .map_err(|_| ScreenshotError::Timeout)?
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = window;
        Err(ScreenshotError::PlatformUnsupported)
    }
}

/// Encodes a snapshot as PNG with gdk-pixbuf, which does not need cairo-rs's
/// `png` feature on Tauri's cairo-rs.
///
/// gdk requires the GTK main thread. The snapshot callback runs there, and Tauri
/// initializes GTK on that thread.
#[cfg(target_os = "linux")]
fn encode_png(surface: gtk::cairo::Surface) -> Result<Screenshot, ScreenshotError> {
    use gtk::{cairo::ImageSurface, gdk};

    let encode_error = |message: String| {
        ScreenshotError::EncodeFailed(format!(
            "Failed to encode WebKitGTK snapshot as PNG: {message}"
        ))
    };
    let image = ImageSurface::try_from(surface)
        .map_err(|_| encode_error("snapshot is not an image surface".to_string()))?;
    let pixbuf = gdk::pixbuf_get_from_surface(&image, 0, 0, image.width(), image.height())
        .ok_or_else(|| encode_error("gdk could not read the surface".to_string()))?;
    let data = pixbuf
        .save_to_bufferv("png", &[])
        .map_err(|error| encode_error(error.to_string()))?;

    Ok(Screenshot { data })
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use gtk::cairo::{Context, Format, ImageSurface};

    #[test]
    fn encode_png_keeps_size_and_unpremultiplies_pixels() {
        // SAFETY: no other test uses gdk. The pixel conversion does not need a display,
        // so the test only marks this thread as the GDK main thread.
        unsafe { gtk::gdk::set_initialized() };

        let surface = ImageSurface::create(Format::ARgb32, 4, 2).unwrap();
        let context = Context::new(&surface).unwrap();

        // Left half: opaque red. Right half: half-transparent blue.
        context.set_source_rgba(1.0, 0.0, 0.0, 1.0);
        context.rectangle(0.0, 0.0, 2.0, 2.0);
        context.fill().unwrap();
        context.set_source_rgba(0.0, 0.0, 1.0, 0.5);
        context.rectangle(2.0, 0.0, 2.0, 2.0);
        context.fill().unwrap();
        drop(context);

        let screenshot = encode_png((*surface).clone()).unwrap();
        let png = image::load_from_memory_with_format(&screenshot.data, image::ImageFormat::Png)
            .unwrap()
            .to_rgba8();

        assert_eq!(png.dimensions(), (4, 2));
        assert_eq!(png.get_pixel(0, 0).0, [255, 0, 0, 255]);

        // Cairo stores premultiplied blue (about 128); the PNG must hold straight blue.
        let [red, green, blue, alpha] = png.get_pixel(3, 1).0;
        assert_eq!((red, green), (0, 0));
        assert!(blue >= 254, "blue is not unpremultiplied: {blue}");
        assert!((127..=128).contains(&alpha), "unexpected alpha: {alpha}");
    }
}
