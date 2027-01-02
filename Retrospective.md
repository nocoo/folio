# Retrospective

Accident narratives for this repo.

事故经过与根因只记在本文件；一次性事故到此为止。会复发的项目约束可往已有 `AGENTS.md` 追加一行；跨项目经验归全局规则，可确定性验证的预防措施落到测试或 hook。

## 2027-01-02 — `foliate-paginator` unitless `margin` collapsed EPUB viewport height

- **Incident**: In `v0.8.3`, setting `renderer.setAttribute('margin', '44')` without a `px` unit made `foliate-paginator`'s CSS Grid row track `minmax(var(--_margin), 1fr)` invalid at computed-value time, collapsing the reading iframe into the middle third of the screen.
- **Root cause**: `foliate-paginator` forwards `margin`, `gap`, `max-inline-size`, and `max-block-size` directly to CSS custom properties, so CSS length attributes require explicit units (`48px`), not bare numbers.
- **Prevention**: Pass `'48px'` and assert both `margin` unit suffix and rendered iframe height ratio (`>= 70%` of host height) in `scripts/browser-check.mjs`.
