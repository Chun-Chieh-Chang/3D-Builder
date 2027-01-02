//! The content security policy of the page's workers (ADR 0344). A dedicated worker takes its policy from the response of its own script, and
//! Tauri sends one with HTML only, so without this a worker may evaluate text and connect to any host.
//!
//! The header goes on every script. On one the page loads as a module it has no effect: there the policy of the page (tauri.conf.json) holds.

use std::borrow::Cow;
use tauri::http::{header::CONTENT_SECURITY_POLICY, HeaderValue, Request, Response};

/// The workers that load OCCT. Its binding code (embind) builds each method's caller with `new Function`, so these cannot refuse `eval`.
/// `tests/phase5/desktop-csp.test.ts` compares this list with the workers' sources.
const OCCT_WORKERS: &[&str] = &["kernel.worker", "job.worker", "probe.worker"];

/// The program's own scripts only: these workers get their data by message and connect to nothing.
const STRICT: &str = "default-src 'none'; script-src 'self'";
/// `'unsafe-eval'` also lets WebAssembly compile; the two `.wasm` files are fetched from the program itself.
const OCCT: &str = "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self'";

/// The policy for the script at `path`, or None when it is not a script. A name that is not listed gets the strict one.
fn policy(path: &str) -> Option<&'static str> {
    let name = path.rsplit('/').next()?;
    if !(name.ends_with(".js") || name.ends_with(".mjs")) {
        return None;
    }
    // the bundler names a worker `<source name>-<hash>.js`
    let occt = OCCT_WORKERS.iter().any(|w| name.strip_prefix(w).is_some_and(|rest| rest.starts_with('-')));
    Some(if occt { OCCT } else { STRICT })
}

pub fn add(request: Request<Vec<u8>>, response: &mut Response<Cow<'static, [u8]>>) {
    if let Some(policy) = policy(request.uri().path()) {
        response.headers_mut().insert(CONTENT_SECURITY_POLICY, HeaderValue::from_static(policy));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_workers_that_load_occt_may_evaluate_text() {
        for name in OCCT_WORKERS {
            assert_eq!(policy(&format!("/assets/{name}-B4TJs0d9.js")), Some(OCCT));
        }
        for path in ["/assets/opfsWrite.worker-a.js", "/assets/meshPicks.worker-a.js", "/assets/pdf.worker.min-a.mjs", "/assets/index-a.js"] {
            assert_eq!(policy(path), Some(STRICT), "{path}");
        }
        // a name that only begins or ends like a listed one is not that worker
        assert_eq!(policy("/assets/kernel.workerX-a.js"), Some(STRICT));
        assert_eq!(policy("/assets/my-kernel.worker-a.js"), Some(STRICT));
    }

    #[test]
    fn what_is_not_a_script_is_left_alone() {
        for path in ["/", "/index.html", "/assets/index-a.css", "/assets/planegcs-a.wasm"] {
            assert_eq!(policy(path), None, "{path}");
        }
    }

    #[test]
    fn a_script_gets_the_header_and_the_page_keeps_its_own() {
        let get = |uri: &str| Request::builder().uri(uri).body(Vec::new()).unwrap();
        let mut script = Response::new(Cow::Borrowed(&b""[..]));
        add(get("tauri://localhost/assets/job.worker-a.js"), &mut script);
        assert_eq!(script.headers()[CONTENT_SECURITY_POLICY], OCCT);
        let mut page = Response::new(Cow::Borrowed(&b""[..]));
        page.headers_mut().insert(CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'self'"));
        add(get("tauri://localhost/index.html"), &mut page);
        assert_eq!(page.headers()[CONTENT_SECURITY_POLICY], "default-src 'self'");
    }
}
