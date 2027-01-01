# Third-party notices

The locally bundled NPC preview viewer includes these pinned open-source browser dependencies:

- [Three.js 0.182.0](https://github.com/mrdoob/three.js) — MIT License.
- [fflate 0.8.2](https://github.com/101arrowz/fflate) — MIT License.

The browser bundle is generated locally with [esbuild 0.25.12](https://github.com/evanw/esbuild), also MIT licensed. esbuild is a build-time tool and is not shipped as a runtime dependency.

The generated `npc-preview.bundle.js` retains upstream legal comments inline. No remote JavaScript CDN is required at runtime.
