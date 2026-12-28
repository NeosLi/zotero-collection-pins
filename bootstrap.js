/* Collection Pins - Zotero bootstrap entry point */

var collectionPinsRootURI = null;

function install(data, reason) {}

async function startup(data, reason) {
  try {
    collectionPinsRootURI = data.rootURI;
    Services.scriptloader.loadSubScript(data.rootURI + "collectionpins.js");
    if (typeof CollectionPins === "undefined") {
      throw new Error("Collection Pins: collectionpins.js did not load");
    }
    await CollectionPins.init({
      id: data.id,
      version: data.version,
      rootURI: data.rootURI
    });
    for (const win of Zotero.getMainWindows()) {
      CollectionPins.addToWindow(win);
    }
  }
  catch (e) {
    Zotero.logError(e);
  }
}

function onMainWindowLoad({ window }) {
  try {
    if (typeof CollectionPins !== "undefined") {
      CollectionPins.addToWindow(window);
    }
  }
  catch (e) {
    Zotero.logError(e);
  }
}

function onMainWindowUnload({ window }) {
  try {
    if (typeof CollectionPins !== "undefined") {
      CollectionPins.removeFromWindow(window);
    }
  }
  catch (e) {
    Zotero.logError(e);
  }
}

function shutdown(data, reason) {
  try {
    if (typeof CollectionPins !== "undefined") {
      CollectionPins.shutdown();
    }
  }
  catch (e) {
    Zotero.logError(e);
  }
  collectionPinsRootURI = null;
}

function uninstall(data, reason) {}
