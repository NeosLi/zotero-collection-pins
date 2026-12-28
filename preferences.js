/* Collection Pins - preferences pane script (runs in Zotero prefs window sandbox) */

"use strict";

(function () {
  const PANE_ID = "collectionpins-pane";
  const XHTML_NS = "http://www.w3.org/1999/xhtml";
  let busy = false;

  function getApi() {
    try {
      return Zotero.CollectionPins || null;
    }
    catch (e) {
      return null;
    }
  }

  function readState() {
    const api = getApi();
    if (!api) return null;
    try {
      return JSON.parse(api.getStateJSON());
    }
    catch (e) {
      try {
        Zotero.logError(e);
      }
      catch (e2) {}
      return null;
    }
  }

  function make(doc, tag, className, text) {
    const node = doc.createElementNS(XHTML_NS, tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeButton(doc, label, className, title) {
    const btn = make(doc, "button", className || "collectionpins-btn", label);
    btn.type = "button";
    if (title) btn.title = title;
    return btn;
  }

  function render(root, container) {
    const doc = root.ownerDocument;
    const state = readState();
    container.replaceChildren();

    if (!state) {
      container.appendChild(make(doc, "div", "collectionpins-empty", "插件尚未就绪，请关闭此设置窗口后重新打开。"));
      return;
    }

    const collections = state.collections || [];
    const pins = state.pins || [];
    const hidden = state.hidden || [];

    container.appendChild(make(
      doc, "p", "collectionpins-desc",
      "把常用收藏夹置顶到同级列表的顶部，隐藏不常用的收藏夹。所有收藏夹都能用 ↑/↓ 调整同级显示顺序：置顶项只在置顶项之间排序，未置顶项只在未置顶项之间排序，置顶项始终排在前面。修改会立即生效并自动保存。"
    ));

    const toolbar = make(doc, "div", "collectionpins-toolbar");
    toolbar.appendChild(make(
      doc, "div", "collectionpins-summary",
      "共 " + collections.length + " 个收藏夹 · 已置顶 " + pins.length + " 个 · 已隐藏 " + hidden.length + " 个"
    ));
    const unhideBtn = makeButton(doc, "取消全部隐藏", "collectionpins-btn", "显示所有被隐藏的收藏夹");
    unhideBtn.disabled = hidden.length === 0;
    unhideBtn.addEventListener("click", () => {
      run(root, container, api => api.unhideAll());
    });
    toolbar.appendChild(unhideBtn);
    container.appendChild(toolbar);

    const list = make(doc, "div", "collectionpins-list");
    if (!collections.length) {
      list.appendChild(make(doc, "div", "collectionpins-empty", "当前文库中没有找到收藏夹。"));
    }

    for (const c of collections) {
      const row = make(doc, "div", "collectionpins-row" + (c.hidden ? " is-hidden" : ""));
      row.setAttribute("data-key", c.key);
      row.style.paddingLeft = (10 + (c.depth || 0) * 16) + "px";

      // Siblings in the same block (pinned or unpinned) determine the up/down
      // order. `collections` arrives in display order, so filtering keeps it.
      const siblings = collections
        .filter(x => x.libraryID === c.libraryID && x.parentID === c.parentID && !!x.pinned === !!c.pinned && !x.hidden);
      const rank = siblings.findIndex(x => x.key === c.key);

      const badge = make(doc, "span", "collectionpins-badge" + (c.pinned ? "" : " is-empty"), c.pinned ? "置顶" : "");
      if (c.pinned) {
        badge.title = "同级置顶顺序第 " + (rank + 1) + " / " + siblings.length + " 位";
      }
      row.appendChild(badge);

      const name = make(doc, "span", "collectionpins-name", c.name);
      name.title = c.path || c.name;
      row.appendChild(name);

      if (c.hidden) {
        row.appendChild(make(doc, "span", "collectionpins-tag", "已隐藏"));
      }

      const pinLabel = make(doc, "label", "collectionpins-check");
      pinLabel.title = "置顶到同一父收藏夹下列表的顶部";
      const pinCheck = make(doc, "input");
      pinCheck.type = "checkbox";
      pinCheck.checked = !!c.pinned;
      pinCheck.addEventListener("change", () => {
        run(root, container, api => api.setPinned(c.key, pinCheck.checked));
      });
      pinLabel.appendChild(pinCheck);
      pinLabel.appendChild(make(doc, "span", "", "置顶"));
      row.appendChild(pinLabel);

      const moveGroup = make(doc, "span", "collectionpins-move-group");
      const up = makeButton(doc, "↑", "collectionpins-btn collectionpins-move", c.pinned ? "在同级置顶项中上移" : "在同级未置顶项中上移");
      up.disabled = c.hidden || rank <= 0;
      up.setAttribute("aria-label", "上移");
      up.addEventListener("click", () => {
        if (rank <= 0) return;
        run(root, container, api => api.moveCollection(c.key, -1));
      });
      const down = makeButton(doc, "↓", "collectionpins-btn collectionpins-move", c.pinned ? "在同级置顶项中下移" : "在同级未置顶项中下移");
      down.disabled = c.hidden || rank === -1 || rank >= siblings.length - 1;
      down.setAttribute("aria-label", "下移");
      down.addEventListener("click", () => {
        if (rank === -1 || rank >= siblings.length - 1) return;
        run(root, container, api => api.moveCollection(c.key, 1));
      });
      moveGroup.appendChild(up);
      moveGroup.appendChild(down);
      row.appendChild(moveGroup);

      const hideLabel = make(doc, "label", "collectionpins-check");
      hideLabel.title = "在左侧收藏夹树中隐藏（不删除数据）";
      const hideCheck = make(doc, "input");
      hideCheck.type = "checkbox";
      hideCheck.checked = !!c.hidden;
      hideCheck.addEventListener("change", () => {
        run(root, container, api => api.setHidden(c.key, hideCheck.checked));
      });
      hideLabel.appendChild(hideCheck);
      hideLabel.appendChild(make(doc, "span", "", "隐藏"));
      row.appendChild(hideLabel);

      list.appendChild(row);
    }
    container.appendChild(list);

    const footer = make(doc, "div", "collectionpins-footer");
    footer.appendChild(make(
      doc, "span", "collectionpins-hint",
      "↑/↓ 调整同一父收藏夹中的显示顺序：置顶项只在置顶项之间、未置顶项只在未置顶项之间移动，置顶项始终排在前面；隐藏的收藏夹会连同其子收藏夹一起隐藏。"
    ));
    container.appendChild(footer);
  }

  async function run(root, container, fn) {
    if (busy) return;
    const api = getApi();
    if (!api) return;
    busy = true;
    container.classList.add("is-busy");
    try {
      await fn(api);
    }
    catch (e) {
      try {
        Zotero.logError(e);
      }
      catch (e2) {}
    }
    finally {
      busy = false;
      container.classList.remove("is-busy");
    }
    render(root, container);
  }

  function init(root) {
    let container = null;
    try {
      container = root.querySelector("#collectionpins-content");
      if (!container) {
        const doc = root.ownerDocument;
        container = doc.getElementById("collectionpins-content");
      }
    }
    catch (e) {}
    if (!container) return;

    if (!getApi()) {
      const doc = root.ownerDocument;
      container.replaceChildren();
      container.appendChild(make(doc, "div", "collectionpins-empty", "插件尚未就绪，请稍后重新打开此页。"));
      return;
    }
    render(root, container);
  }

  // The pane's markup is inserted after its scripts load ('load'), and
  // 'showing' is dispatched each time the pane is displayed.
  function onPaneEvent(event) {
    const target = event.target;
    if (!target || target.id !== PANE_ID) return;
    init(target);
  }
  document.addEventListener("load", onPaneEvent, true);
  document.addEventListener("showing", onPaneEvent, true);
})();
