// The policy is placed before supplied markup so later markup cannot relax it.
// Content has no scripts, forms, frames, or access to application credentials.
export function offerDocument(html) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline' https:; img-src https: data:; font-src https: data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<meta name="referrer" content="no-referrer"><base target="_blank">
<style>html,body{margin:0;max-width:100%;overflow-wrap:anywhere}img{max-width:100%;height:auto}*{box-sizing:border-box}</style>
</head><body>${html}</body></html>`;
}
