# 0021. The public page: one thread, moved by the scrollbar

Date: 2026-12-30
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: `frontend/src/pages/landing/`, `frontend/src/pages/login/` · supersedes [ADR-0005](0005-welcome-page-3d.md) · [ADR-0013](0013-live-dashboard.md) (GSAP)

## Context

- `/welcome` is what an owner of a trading company sees first. It has one task: a visitor books a demo ("احجز عرضًا").
- Wethaq means bond. The idea of the page is one glowing thread that ties a business together: it breaks out of the seal, binds real pages of the product, collects scattered papers, follows one deal, becomes the line of an answer, shows what demand may do after today, and ends as the seal, which is the button.
- The thread must never jump or disappear, forwards or backwards, on a computer or a phone.

## Decision

1. **The page is a page of the web app**, at `/welcome`, downloaded when it is opened. The pages of signing in go on with it: the seal and the thread stand beside the form (`login/gate.ts`), drawn by the same parts. Gold is the colour before signing in, green the one after it. The scene says what the server does: the thread is pulled tight and light shows in the cracks while it answers, a refusal plucks the thread, and the seal closes when the user is let in. It adds no time to signing in, and the form works without it.
2. **One spline and one timeline.** The thread has 288 nodes. A shape is a place for each node, so any shape can become any other. The timeline counts in screens of scrolling and only moves the numbers of `State`, so every place of the page can be drawn again.
3. **The scrollbar sets a goal, and the film follows it with weight** (`glide.ts`): a critically damped spring with a top speed, on the clock of the frames. The place of the film is a number with a fraction, because a browser rounds a scroll position to whole pixels and one pixel of scrolling is several of the scene. When the visitor stops between two scenes, the film goes on to the next complete one. Nothing on the page moves with the scrolling itself. GSAP holds the timeline, and `glide.ts` sets its time.
4. **The same border as ADR-0005**: `mountFilm` knows nothing of React, and `LandingPage.tsx` nothing of three. The words are HTML in `dict.ts`, in Arabic and English.
5. **The scene has one direction in both languages.** Time and the deal run from right to left, as in the captured pages, which are Arabic. Only the words turn.
6. **The figures are sample data and the page says so.** They are the exception to "every number on a page comes from the API": a visitor has no company. They come from `wethaq-syn-v1`; where each one is from is in `frontend/README.md`. No customer, result or certificate is claimed.
7. **IBM Plex Sans Arabic for everything**, as in the app, so the page and the product look like one thing and no other font is downloaded. The texts are in plain standard Arabic, without dialect: a company buys the system.
8. **Without WebGL2, and with reduced motion, it is a page to read** with a picture for each scene.

## Consequences

- The page adds about 60 kB gzip of its own code beside `three` (144 kB, shared with the dashboard), and about 500 kB of pictures. The first file of the app does not carry it.
- The captures show the app of the day they were made. After a visible change of those pages, they are made again by hand.
- Scrolling with a smoothing library and ScrollTrigger was measured and not kept: at 120 frames a second the thread changed the direction of its acceleration about 60 times in three seconds of scrolling, and with the spring at most 5 times.
- The page takes the wheel for itself and leads it by at most 1.15 screens. A finger, the keys and the scrollbar scroll the page as anywhere.
- The shaders are ours to maintain. Tests check the texts, the figures and the composition, not the picture, so a change needs a look in a browser, in both languages and at phone width.
- A change of `landing/stage/` is a change of the login page too, so both are looked at.
- A page behind sign-in imports nothing from `landing/` or `login/`.
