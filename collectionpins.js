/*
 * Collection Pins - pin collections to the top of the Zotero collections tree
 * and hide collections from the tree. Data is never deleted.
 */

var CollectionPins = {
  id: null,
  version: null,
  rootURI: null,

  PREF_PINS: "extensions.collectionpins.pins",
  PREF_HIDDEN: "extensions.collectionpins.hidden",
  PREF_ORDER: "extensions.collectionpins.order",
  PREF_APPLIED: "extensions.collectionpins.defaultsApplied",
  PANE_ID: "collectionpins-pane",

  // Defaults for this library: pin PHA (and 发酵技术), hide the old EndNote restore library
  DEFAULT_PINS: ["YQTANBD3", "TJVKVL5L"],
  DEFAULT_HIDDEN: ["YKCDD4WA"],

  _rowProtoPatched: false,
  _origGetChildren: null,
  _windows: new Map(),
  _views: new Set(),
  _refreshChain: null,
  _refreshTimer: null,
  _shutdown: false,

  // ------------------------------------------------------------------ lifecycle

  async init({ id, version, rootURI }) {
    this.id = id;
    this.version = version;
    this.rootURI = rootURI;
    this._refreshChain = Promise.resolve();
    Zotero.CollectionPins = this;

    await this._ensureDefaults();
    this._patchRowPrototype();

    try {
      await Zotero.PreferencePanes.register({
        pluginID: this.id,
        src: rootURI + "preferences.xhtml",
        id: this.PANE_ID,
        label: "收藏夹置顶与隐藏",
        image: rootURI + "icon.png",
        scripts: [rootURI + "preferences.js"],
        stylesheets: [rootURI + "pane.css"]
      });
    }
    catch (e) {
      Zotero.logError(e);
    }
    Zotero.debug("Collection Pins: initialized v" + version);
  },

  shutdown() {
    this._shutdown = true;
    if (this._refreshTimer) {
      try {
        clearTimeout(this._refreshTimer);
      }
      catch (e) {}
      this._refreshTimer = null;
    }
    if (this._rowProtoPatched && Zotero.CollectionTreeRow) {
      try {
        Zotero.CollectionTreeRow.prototype.getChildren = this._origGetChildren;
      }
      catch (e) {
        Zotero.logError(e);
      }
    }
    this._rowProtoPatched = false;
    this._origGetChildren = null;

    for (const win of Array.from(this._windows.keys())) {
      try {
        this.removeFromWindow(win);
      }
      catch (e) {
        Zotero.logError(e);
      }
    }
    this._windows.clear();
    this._views.clear();

    try {
      if (Zotero.CollectionPins === this) {
        delete Zotero.CollectionPins;
      }
    }
    catch (e) {}
  },

  // ------------------------------------------------------------------ prefs

  _readArray(pref) {
    try {
      const raw = Zotero.Prefs.get(pref, true);
      if (!raw) return [];
      const value = JSON.parse(raw);
      if (!Array.isArray(value)) return [];
      return Array.from(new Set(value.filter(k => typeof k === "string" && k)));
    }
    catch (e) {
      return [];
    }
  },

  _getPins() {
    return this._readArray(this.PREF_PINS);
  },

  _getHidden() {
    return this._readArray(this.PREF_HIDDEN);
  },

  _setPins(pins) {
    Zotero.Prefs.set(this.PREF_PINS, JSON.stringify(Array.from(new Set(pins))), true);
  },

  _setHidden(hidden) {
    Zotero.Prefs.set(this.PREF_HIDDEN, JSON.stringify(Array.from(new Set(hidden))), true);
  },

  _getOrder() {
    return this._readArray(this.PREF_ORDER);
  },

  _setOrder(order) {
    Zotero.Prefs.set(this.PREF_ORDER, JSON.stringify(Array.from(new Set(order))), true);
  },

  async _ensureDefaults() {
    try {
      if (Zotero.Prefs.get(this.PREF_APPLIED, true)) return;
      const keys = new Set(this._getAllCollections().map(c => c.key));
      const pins = this.DEFAULT_PINS.filter(k => keys.has(k));
      const hidden = this.DEFAULT_HIDDEN.filter(k => keys.has(k));

      if (!this._getPins().length && pins.length) {
        this._setPins(pins);
      }
      if (!this._getHidden().length && hidden.length) {
        this._setHidden(hidden);
      }
      Zotero.Prefs.set(this.PREF_APPLIED, true, true);
    }
    catch (e) {
      Zotero.logError(e);
    }
  },

  // ------------------------------------------------------------------ data

  _getAllCollections() {
    const out = [];
    const seen = new Set();
    let libraries = [];
    try {
      libraries = Zotero.Libraries.getAll() || [];
    }
    catch (e) {
      libraries = [];
    }
    for (const lib of libraries) {
      let cols = [];
      try {
        cols = Zotero.Collections.getByLibrary(lib.libraryID, true) || [];
      }
      catch (e) {
        cols = [];
      }
      for (const c of cols) {
        if (!c || c.deleted || seen.has(c.key)) continue;
        seen.add(c.key);
        out.push(c);
      }
    }
    return out;
  },

  _compareNames(a, b) {
    a = a || "";
    b = b || "";
    try {
      if (Zotero.localeCompare) return Zotero.localeCompare(a, b);
    }
    catch (e) {}
    return String(a).localeCompare(String(b));
  },

  // Display order for sibling collections: pinned first (in pin order), then
  // the custom order for the rest, then whatever is left in Zotero's own
  // (alphabetical) order. Returning 0 for two unordered rows keeps Zotero's
  // order because Array.prototype.sort is stable.
  _buildComparator() {
    const pinIndex = new Map();
    this._getPins().forEach((k, i) => pinIndex.set(k, i));
    const orderIndex = new Map();
    this._getOrder().forEach((k, i) => orderIndex.set(k, i));
    return (a, b) => {
      const pa = pinIndex.get(a.key);
      const pb = pinIndex.get(b.key);
      const ha = pa !== undefined;
      const hb = pb !== undefined;
      if (ha !== hb) return ha ? -1 : 1;
      if (ha && hb) return pa - pb;
      const oa = orderIndex.get(a.key);
      const ob = orderIndex.get(b.key);
      if (oa === undefined && ob === undefined) return 0;
      if (oa === undefined) return 1;
      if (ob === undefined) return -1;
      return oa - ob;
    };
  },

  getState() {
    const pins = this._getPins();
    const hidden = this._getHidden();
    const hiddenSet = new Set(hidden);
    const pinIndex = new Map();
    pins.forEach((k, i) => pinIndex.set(k, i));

    const all = this._getAllCollections();
    let libraries = [];
    try {
      libraries = Zotero.Libraries.getAll() || [];
    }
    catch (e) {
      libraries = [];
    }

    const collections = [];
    for (const lib of libraries) {
      const libCols = all.filter(c => c.libraryID === lib.libraryID);
      if (!libCols.length) continue;
      const byId = new Map(libCols.map(c => [c.id, c]));
      const children = new Map();
      for (const c of libCols) {
        const pid = c.parentID && byId.has(c.parentID) ? c.parentID : 0;
        if (!children.has(pid)) children.set(pid, []);
        children.get(pid).push(c);
      }
      for (const arr of children.values()) {
        arr.sort(this._buildComparator());
      }
      const walk = (list, depth, ancestors) => {
        for (const c of list) {
          const pathNames = [...ancestors, c.name];
          collections.push({
            id: c.id,
            key: c.key,
            name: c.name,
            parentID: c.parentID || 0,
            libraryID: c.libraryID,
            libraryName: lib.name,
            depth,
            path: [lib.name, ...pathNames].join(" / "),
            pinned: pinIndex.has(c.key),
            pinIndex: pinIndex.has(c.key) ? pinIndex.get(c.key) : -1,
            hidden: hiddenSet.has(c.key)
          });
          const kids = children.get(c.id);
          if (kids && kids.length) {
            walk(kids, depth + 1, pathNames);
          }
        }
      };
      walk(children.get(0) || [], 0, []);
      // Any orphaned nodes (parent in another library/trash) - show as roots
      const reachable = new Set(collections.map(c => c.id));
      const orphans = libCols.filter(c => !reachable.has(c.id));
      if (orphans.length) {
        const orphanChildren = new Map();
        for (const c of orphans) {
          const pid = c.parentID && byId.has(c.parentID) && orphans.some(o => o.id === c.parentID) ? c.parentID : 0;
          if (!orphanChildren.has(pid)) orphanChildren.set(pid, []);
          orphanChildren.get(pid).push(c);
        }
        for (const arr of orphanChildren.values()) {
          arr.sort(this._buildComparator());
        }
        const walkOrphans = (list, depth, ancestors) => {
          for (const c of list) {
            if (reachable.has(c.id)) continue;
            reachable.add(c.id);
            const pathNames = [...ancestors, c.name];
            collections.push({
              id: c.id,
              key: c.key,
              name: c.name,
              parentID: c.parentID || 0,
              libraryID: c.libraryID,
              libraryName: lib.name,
              depth,
              path: [lib.name, ...pathNames].join(" / "),
              pinned: pinIndex.has(c.key),
              pinIndex: pinIndex.has(c.key) ? pinIndex.get(c.key) : -1,
              hidden: hiddenSet.has(c.key)
            });
            const kids = orphanChildren.get(c.id);
            if (kids && kids.length) walkOrphans(kids, depth + 1, pathNames);
          }
        };
        walkOrphans(orphanChildren.get(0) || [], 0, []);
      }
    }

    return { pins, hidden, order: this._getOrder(), collections };
  },

  getStateJSON() {
    return JSON.stringify(this.getState());
  },

  // ------------------------------------------------------------------ mutations

  async setPinned(key, pinned) {
    if (!key) return;
    let pins = this._getPins();
    if (pinned) {
      if (!pins.includes(key)) pins.push(key);
    }
    else {
      pins = pins.filter(k => k !== key);
    }
    this._setPins(pins);
    await this.refreshAllTrees();
  },

  async setHidden(key, hidden) {
    if (!key) return;
    let list = this._getHidden();
    if (hidden) {
      if (!list.includes(key)) list.push(key);
    }
    else {
      list = list.filter(k => k !== key);
    }
    this._setHidden(list);
    await this.refreshAllTrees();
  },

  async swapPins(keyA, keyB) {
    if (!keyA || !keyB || keyA === keyB) return;
    const pins = this._getPins();
    const i = pins.indexOf(keyA);
    const j = pins.indexOf(keyB);
    if (i === -1 || j === -1) return;
    const tmp = pins[i];
    pins[i] = pins[j];
    pins[j] = tmp;
    this._setPins(pins);
    await this.refreshAllTrees();
  },

  async unhideAll() {
    this._setHidden([]);
    await this.refreshAllTrees();
  },

  // ------------------------------------------------------------------ tree hooks

  _processChildren(children) {
    const hidden = new Set(this._getHidden());
    const visible = children.filter(c => c && !hidden.has(c.key));
    if (visible.length < 2) return visible;
    return visible.slice().sort(this._buildComparator());
  },

  _patchRowPrototype() {
    if (this._rowProtoPatched) return true;
    const Row = Zotero.CollectionTreeRow;
    if (!Row || !Row.prototype || typeof Row.prototype.getChildren !== "function") {
      return false;
    }
    const orig = Row.prototype.getChildren;
    const self = this;
    Row.prototype.getChildren = function () {
      const children = orig.apply(this, arguments);
      if (!children || !children.length) return children;
      if (this.type !== "library" && this.type !== "group" && this.type !== "collection") {
        return children;
      }
      try {
        return self._processChildren(children);
      }
      catch (e) {
        Zotero.logError(e);
        return children;
      }
    };
    this._origGetChildren = orig;
    this._rowProtoPatched = true;
    return true;
  },

  _patchView(view) {
    if (!view || view.__collectionPinsPatched) return;
    if (typeof view._addSortedRow !== "function") return;
    const self = this;
    const orig = view._addSortedRow;
    view._collectionPinsOrigAddSortedRow = orig;
    view._addSortedRow = async function (objectType, id) {
      if (objectType === "collection") {
        let collection = null;
        try {
          collection = await Zotero.Collections.getAsync(id);
        }
        catch (e) {}
        if (collection && collection.key && self._getHidden().includes(collection.key)) {
          return false;
        }
      }
      const idx = await orig.call(this, objectType, id);
      if (objectType === "collection" && typeof idx === "number") {
        // A new row's position depends on pins and the custom sibling order;
        // rebuild the tree shortly instead of patching the row in place.
        self._scheduleRefresh();
      }
      return idx;
    };
    view.__collectionPinsPatched = true;
    this._views.add(view);
  },

  _scheduleRefresh() {
    if (this._refreshTimer) return;
    this._refreshTimer = setTimeout(() => {
      this._refreshTimer = null;
      this.refreshAllTrees();
    }, 60);
  },

  // Move a collection one step up or down among its visible siblings.
  // Pinned collections only move past other pinned siblings (swapping pin
  // order); unpinned ones only move past other unpinned siblings (updating the
  // custom order). A pinned row therefore never crosses into the unpinned
  // block and vice versa.
  async moveCollection(key, direction) {
    if (!key || !direction) return;
    const all = this._getAllCollections();
    const target = all.find(c => c.key === key);
    if (!target) return;
    const hidden = new Set(this._getHidden());
    const parentID = target.parentID || 0;
    const siblings = all
      .filter(c => c.libraryID === target.libraryID && (c.parentID || 0) === parentID)
      .filter(c => !hidden.has(c.key))
      .sort(this._buildComparator());
    const i = siblings.findIndex(c => c.key === key);
    const j = i + direction;
    if (i === -1 || j < 0 || j >= siblings.length) return;
    const other = siblings[j];
    const pinned = this._isPinned(key);
    if (pinned !== this._isPinned(other.key)) return;
    if (pinned) {
      await this.swapPins(key, other.key);
      return;
    }
    // Unpinned: write out the visible group's full order with the two entries
    // swapped, so that a deterministic order replaces Zotero's alphabetical one.
    const next = siblings.map(c => c.key);
    next[i] = other.key;
    next[j] = key;
    const groupKeys = new Set(next);
    const rest = this._getOrder().filter(k => !groupKeys.has(k));
    this._setOrder(rest.concat(next));
    await this.refreshAllTrees();
  },

  // ------------------------------------------------------------------ tree refresh

  refreshAllTrees() {
    const run = async () => {
      for (const win of Zotero.getMainWindows()) {
        let view = null;
        try {
          view = win.ZoteroPane && win.ZoteroPane.collectionsView;
        }
        catch (e) {}
        if (view && view.tree && view.selection) {
          await this._refreshView(view);
        }
      }
    };
    this._refreshChain = (this._refreshChain || Promise.resolve())
      .then(run)
      .catch((e) => {
        Zotero.logError(e);
      });
    return this._refreshChain;
  },

  async _refreshView(view) {
    let currentId = null;
    try {
      const row = view.getRow(view.selection.focused);
      if (row && row.id) currentId = row.id;
    }
    catch (e) {}

    let selectPromise = null;
    try {
      view.selection.selectEventsSuppressed = true;
      await view.reload();
      // reload() leaves selection suppressed; a nested expand may have unsuppressed it
      try {
        view.selection.selectEventsSuppressed = true;
      }
      catch (e) {}
      view.selection.clearSelection();

      let selected = false;
      if (currentId) {
        try {
          selected = await view.selectByID(currentId);
        }
        catch (e) {
          selected = false;
        }
      }
      if (!selected) {
        try {
          selected = await view.selectByID("L" + Zotero.Libraries.userLibraryID);
        }
        catch (e) {
          selected = false;
        }
      }
      if (!selected && view._rows && view._rows.length) {
        try {
          view.selection.select(0);
          selected = true;
        }
        catch (e) {}
      }
    }
    catch (e) {
      Zotero.logError(e);
    }
    finally {
      try {
        if (view.selection && view.selection.selectEventsSuppressed) {
          const promise = view.waitForSelect();
          selectPromise = promise;
          view.selection.selectEventsSuppressed = false;
        }
        else if (view.selection) {
          view.selection.selectEventsSuppressed = false;
        }
      }
      catch (e) {}
    }

    if (selectPromise) {
      try {
        await Promise.race([
          selectPromise,
          new Promise(resolve => setTimeout(resolve, 1200))
        ]);
      }
      catch (e) {}
    }
  },

  // ------------------------------------------------------------------ menus / windows

  addToWindow(win) {
    if (this._shutdown || !win || win.closed) return;
    if (this._windows.has(win)) return;
    const entry = { timer: null, view: null, ctxPopup: null, ctxHandler: null, attached: false };
    this._windows.set(win, entry);
    this._attachWindow(win, entry);
  },

  _attachWindow(win, entry) {
    if (this._shutdown) {
      this._windows.delete(win);
      return;
    }
    try {
      if (win.closed) {
        this._windows.delete(win);
        return;
      }
    }
    catch (e) {
      this._windows.delete(win);
      return;
    }

    this._patchRowPrototype();

    let view = null;
    try {
      view = win.ZoteroPane && win.ZoteroPane.collectionsView;
    }
    catch (e) {}
    if (!view) {
      entry.timer = win.setTimeout(() => {
        entry.timer = null;
        this._attachWindow(win, entry);
      }, 250);
      return;
    }

    if (!entry.view) {
      entry.view = view;
      this._patchView(view);
    }
    if (!entry.attached) {
      entry.attached = true;
      this._installMenus(win, entry);
      // The initial tree build usually happens before the plugin gets a chance
      // to patch the row prototype, so rebuild once after the view is ready.
      win.setTimeout(() => {
        try {
          this.refreshAllTrees();
        }
        catch (e) {
          Zotero.logError(e);
        }
      }, 150);
    }
  },

  _installMenus(win, entry) {
    const doc = win.document;
    const self = this;

    // Tools menu
    const toolsPopup = doc.getElementById("menu_ToolsPopup");
    if (toolsPopup && !doc.getElementById("collectionpins-toolsmenuitem")) {
      try {
        const sep = doc.createXULElement("menuseparator");
        sep.id = "collectionpins-tools-sep";
        const item = doc.createXULElement("menuitem");
        item.id = "collectionpins-toolsmenuitem";
        item.setAttribute("label", "收藏夹置顶与隐藏…");
        item.addEventListener("command", () => self.openPane());
        toolsPopup.appendChild(sep);
        toolsPopup.appendChild(item);
      }
      catch (e) {
        Zotero.logError(e);
      }
    }

    // Collections context menu: appended at the END, because Zotero maps its built-in items by child index.
    const popup = doc.getElementById("zotero-collectionmenu");
    if (popup && !doc.getElementById("collectionpins-ctx-pin")) {
      try {
        const sep = doc.createXULElement("menuseparator");
        sep.id = "collectionpins-ctx-sep";
        const pinItem = doc.createXULElement("menuitem");
        pinItem.id = "collectionpins-ctx-pin";
        pinItem.setAttribute("label", "置顶收藏夹");
        const hideItem = doc.createXULElement("menuitem");
        hideItem.id = "collectionpins-ctx-hide";
        hideItem.setAttribute("label", "隐藏此收藏夹");
        const settingsItem = doc.createXULElement("menuitem");
        settingsItem.id = "collectionpins-ctx-settings";
        settingsItem.setAttribute("label", "收藏夹置顶与隐藏设置…");

        pinItem.addEventListener("command", async () => {
          const key = self._getContextCollectionKey(win);
          if (!key) return;
          await self.setPinned(key, !self._isPinned(key));
        });
        hideItem.addEventListener("command", async () => {
          const key = self._getContextCollectionKey(win);
          if (!key) return;
          await self.setHidden(key, true);
        });
        settingsItem.addEventListener("command", () => self.openPane());

        popup.appendChild(sep);
        popup.appendChild(pinItem);
        popup.appendChild(hideItem);
        popup.appendChild(settingsItem);

        const ctxHandler = () => {
          try {
            const key = self._getContextCollectionKey(win);
            const visible = !!key;
            for (const id of ["collectionpins-ctx-sep", "collectionpins-ctx-pin", "collectionpins-ctx-hide", "collectionpins-ctx-settings"]) {
              const el = doc.getElementById(id);
              if (el) el.hidden = !visible;
            }
            if (!visible) return;
            const pinned = self._isPinned(key);
            const p = doc.getElementById("collectionpins-ctx-pin");
            const h = doc.getElementById("collectionpins-ctx-hide");
            if (p) p.setAttribute("label", pinned ? "取消置顶收藏夹" : "置顶收藏夹");
            if (h) h.setAttribute("label", "隐藏此收藏夹");
          }
          catch (e) {
            Zotero.logError(e);
          }
        };
        popup.addEventListener("popupshowing", ctxHandler);
        entry.ctxPopup = popup;
        entry.ctxHandler = ctxHandler;
      }
      catch (e) {
        Zotero.logError(e);
      }
    }
  },

  _getContextCollectionKey(win) {
    try {
      const pane = win.ZoteroPane;
      const view = pane && pane.collectionsView;
      if (!view) return null;
      const rows = view.getSelectedRows ? view.getSelectedRows() : [];
      const cols = rows.filter(r => r && r.isCollection && r.isCollection() && r.ref && !r.ref.deleted);
      if (cols.length !== 1) return null;
      return cols[0].ref.key || null;
    }
    catch (e) {
      return null;
    }
  },

  _isPinned(key) {
    return this._getPins().includes(key);
  },

  openPane() {
    try {
      Zotero.Utilities.Internal.openPreferences(this.PANE_ID);
    }
    catch (e) {
      Zotero.logError(e);
    }
  },

  removeFromWindow(win) {
    const entry = this._windows.get(win);
    if (!entry) return;
    this._windows.delete(win);
    if (entry.timer) {
      try {
        win.clearTimeout(entry.timer);
      }
      catch (e) {}
      entry.timer = null;
    }
    try {
      const doc = win.document;
      for (const id of [
        "collectionpins-toolsmenuitem", "collectionpins-tools-sep",
        "collectionpins-ctx-sep", "collectionpins-ctx-pin", "collectionpins-ctx-hide", "collectionpins-ctx-settings"
      ]) {
        const el = doc.getElementById(id);
        if (el) el.remove();
      }
      if (entry.ctxPopup && entry.ctxHandler) {
        entry.ctxPopup.removeEventListener("popupshowing", entry.ctxHandler);
      }
    }
    catch (e) {}

    const view = entry.view;
    if (view && view.__collectionPinsPatched) {
      try {
        if (view._collectionPinsOrigAddSortedRow) {
          view._addSortedRow = view._collectionPinsOrigAddSortedRow;
        }
        delete view._collectionPinsOrigAddSortedRow;
        delete view.__collectionPinsPatched;
      }
      catch (e) {}
      this._views.delete(view);
    }
  }
};
