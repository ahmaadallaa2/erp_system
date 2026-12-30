# 0005. 3D on the public pages

Date: 2026-12-26
Status: Accepted. Amended on 2026-12-27 by [ADR-0013](0013-live-dashboard.md): the dashboard has a 3D view too, and uses GSAP. The public pages still do not. Amended on 2026-12-30 by [ADR-0021](0021-public-page-one-thread.md): `/welcome` has a scene of its own, with GSAP, and this one belongs to the pages of signing in
Deciders: Ahmed Alaa (Team Leader)
Related: `frontend/src/pages/welcome/` · [ADR-0002](0002-chart-library.md) (the charts)

## Context

- `/welcome` is a public page that has to explain Wethaq in under a minute and be remembered. Its picture is our own mark in three pieces that lock, over a field of almost 10,000 columns that rise into the word وثاق, become a bar chart and then three options for a purchase while the visitor scrolls, and return to the word.
- The working pages of the ERP must stay fast. The main chunk is 228 kB gzip and may grow by 3 kB at most; the welcome page and its 3D code may take 180 kB together.
- The scene is one fixed camera, one instanced mesh, three small meshes and two shaders. Nothing in it is clicked or dragged.

| Option | For | Against |
| --- | --- | --- |
| **three, used directly** | Known API, typed, does the WebGL state, matrices, extrusion and colour spaces | About 148 kB gzip with the scene, most of it the renderer |
| React Three Fiber + drei | JSX scenes | A second React renderer on top of three, for a scene that never changes its structure |
| Raw WebGL2 | Smallest | We would write and maintain matrices, extrusion, triangulation and context handling ourselves |
| A video or a Lottie file | No 3D code | Fixed size and direction, cannot follow the text from right to left, blurs, and is not generated from our SVG files |

## Decision

1. **Plain `three`, pinned to an exact version** (0.188.0, with the same `@types/three`), because three changes its API in minor releases. No React Three Fiber, GSAP or scroll library.
2. **Only the public pages, `/welcome` and `/login`, may load it.** The scene is a lazy chunk, fetched after the text is on the page and the browser has given a WebGL2 context. No page behind sign-in imports from `src/pages/welcome/scene/`. (Until 2026-12-26 only `/welcome`; the leader added `/login`, so that signing in does not leave the place the visitor is in. The two pages are routes of one layout, `PublicStage`, and share one canvas.)
3. **The scene is behind one function**, `mountScene(canvas, gl, options)`. It returns a handle: another page is shown, the page waits, dispose. React knows nothing about three, and three knows nothing about React.
4. **The field is one instanced draw, and the vertex shader computes the heights** from `gl_InstanceID`, the time and a small texture that holds the word. JavaScript sends it a few numbers per frame. The chart and the options are two more height functions in the same shader, so a change of shape is two numbers taken from the scroll position: how far a shape stands instead of the word, and which of the two it is.
5. **The word and the mark are generated from our SVG files** when the page opens. Letters are sampled at a third of a stroke. Dots are smaller than a stroke and would sample to ragged shapes, so they take two by two whole columns.
6. **Without 3D the page is complete.** All text is HTML. With no WebGL2 or a lost context the logo stands in place of the scene; with `prefers-reduced-motion` one still frame is drawn for each section.
7. **Scrolling stays native.** The scene reads `scrollY` and never listens to the wheel or to a touch.
8. **The scene asks for less when the device cannot give more.** It averages 20 frames: above 24 ms it drops to one pixel per CSS pixel, and above 45 ms after that it goes to the still frames. After 24 seconds without a scroll it stops drawing.

## Consequences

- The rest of the app pays under 2 kB: the two pages without the scene.
- A sign-in page that staff open every day now downloads the scene once, after the form is ready. The browser keeps it after that.
- An update of three is a deliberate step: change both pinned versions and look at the page again.
- On a computer without a graphics card the visitor sees still pictures and not the movement. The text and the buttons are the same.
- The shaders are ours to maintain. There is no automatic test of the picture, so a change needs a look in a browser, in Arabic and in English.
- The login page no longer follows its Figma frame.
- Every mount creates its own canvas and gives its context back at once, because browsers keep only a few contexts alive.
