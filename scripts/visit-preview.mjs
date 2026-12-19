// No database connection or real server actions in a credential-free Vercel preview.
import { writeFile } from "node:fs/promises";
import { build } from "esbuild";

const env = process.env;
if (env.VERCEL_ENV === "preview" && !env.NEXT_PUBLIC_SUPABASE_URL && !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  const result = await build({
    entryPoints: ["scripts/visit-sample.jsx"], bundle: true, write: false, minify: true,
    jsx: "automatic", outdir: "out", metafile: true,
    define: { "process.env.NODE_ENV": '"production"', BUILD_SHA: JSON.stringify((env.VERCEL_GIT_COMMIT_SHA || "local").slice(0,7)) },
    plugins: [{ name: "synthetic-actions", setup(b) {
      b.onResolve({filter: /^next\/link$/}, () => ({path:"link",namespace:"sample-link"}));
      b.onLoad({filter: /.*/,namespace:"sample-link"}, () => ({loader:"jsx",resolveDir:process.cwd(),contents:
        'export default function Link({children}) {return <span>{children}</span>}' }));
      b.onResolve({filter: /^\.\/actions$/}, () => ({path:"sample",namespace:"fixture"}));
      b.onLoad({filter: /.*/,namespace:"fixture"}, () => ({contents:
        "export const linkEntry=()=>({error:\"Sample only\"}), setStatus=(_,fd)=>window.sampleVisit.mark(fd), undoVisit=fd=>window.sampleVisit.undo(fd)"}));
    }}],
  });
  if (Object.keys(result.metafile.inputs).some(p => p.includes("supabase") || p.endsWith("actions.ts"))) {
    throw new Error("Preview must not include data clients or server actions");
  }
  const file = ext => result.outputFiles.find(f => f.path.endsWith(ext)).text;
  await writeFile("public/visit-preview.html", `<!doctype html><html lang="en" data-theme="ivory" data-mode="light"><head>
    <meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
    <title>Hermosa OS · Sample booking</title><style>${file(".css")}body{font-family:system-ui,sans-serif}</style>
    </head><body><div id="sample"></div><script>${file(".js").replaceAll("</script", "<\\/script")}</script></body></html>`);
}
