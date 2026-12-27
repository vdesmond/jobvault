import esbuild from "esbuild";

const prod = process.argv[2] === "production";

const context = await esbuild.context({
  banner: { js: "/* JobVault — bundled by esbuild. Source: https://github.com/vdesmond/jobvault */" },
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian"],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
  minify: prod,
});

if (prod) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
