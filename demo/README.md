# demo/ — mini chat (teaching ke liye)

Ye asli app ka chhota version hai: **ek server file + ek client file + ek HTML**.
Koi npm dependency nahi. Isko padho, chalao, todo — phir `server/` aur `public/`
ke asli files compare karo.

```sh
node demo/server.js
# browser: http://localhost:4050
```

Do windows kholo aur ek me message bhejo — dusre me SSE se turant aayega.

Kya-kya hai:

| File | Kya sikhata hai |
| --- | --- |
| `index.html` | semantic HTML, flex layout, `100dvh`, mobile media query |
| `app.js` | DOM render, `textContent` se XSS safety, fetch POST, SSE client |
| `server.js` | `node:http`, static + MIME, JSON body parser + size limit, SSE hub + heartbeat |

Poora explanation: [`../TUTORIAL.md`](../TUTORIAL.md) (Chapter 2–5).
