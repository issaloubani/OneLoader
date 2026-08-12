async function _start_game() {
    const rafResolve = () => new Promise(resolve => requestAnimationFrame(resolve));

    let scripts = [
        "js/libs/pixi.js",
        "js/libs/pixi-tilemap.js",
        "js/libs/pixi-picture.js",
        // Part of the stock RPG Maker MV library set and shipped with the game, but absent
        // from this list. Graphics._createFPSMeter uses the FPSMeter global it defines.
        "js/libs/fpsmeter.js",
        "js/libs/lz-string.js",
        "js/libs/iphone-inline-video.browser.js",
        "js/rpg_core.js",
        "js/rpg_managers.js",
        "js/rpg_objects.js",
        "js/rpg_scenes.js",
        "js/rpg_sprites.js",
        "js/rpg_windows.js",
        "js/plugins.js",
        "modloader/patchplugins.js",
        "js/main.js"
    ];

    let headAppendix = [
        {rel: "icon",href:"icon/icon.png",type:"image/png"},
        {rel: "apple-touch-icon", href:"icon/icon.png"},
        {rel: "stylesheet", type:"text/css", href:"fonts/gamefont.css"}
    ];

    $oneLoaderGui.setHt("Starting the game");
    $oneLoaderGui.setPbCurr(0);
    $oneLoaderGui.setPbMax(headAppendix.length + scripts.length);

    async function prepareIconData() {
        return "data:image/png;base64," + (await _vfs_resolve_file("icon/icon.png")).toString("base64");
    }

    for (let a of headAppendix) {
        $oneLoaderGui.inc();
        await rafResolve();
        if (a.rel === "icon" && !a.href) { a.href = await prepareIconData(); }
        let l = document.createElement("link");
        for (let k in a) {
            l.setAttribute(k, a[k]);
        }
        document.body.appendChild(l);
        if (a.rel && a.rel === "stylesheet") {
            let p = new Promise(resolve => {
                l.onload = resolve;
            });
            await p;
        }
    }
    let pluginScriptLoads = [];

    for (let script of scripts) {
        $oneLoaderGui.inc();
        $oneLoaderGui.setHt("This may take up to 25 seconds", true);
        await rafResolve();

        /*
         * main.js calls PluginManager.setup, which appends one <script> per plugin. In an
         * ordinary boot the browser's load event does not fire until those have executed, so
         * every plugin is in place before SceneManager.run. Invoking window.onload() by hand
         * throws that guarantee away: SceneManager.initialize then runs against a stock
         * engine with none of the game's overrides applied. Record each plugin script as it
         * is queued so the boot can wait for them below.
         */
        if (script === "js/main.js" && window.PluginManager && PluginManager.loadScript) {
            const _oneloader_loadScript = PluginManager.loadScript;
            PluginManager.loadScript = function (name) {
                _oneloader_loadScript.call(this, name);
                const el = document.body.lastChild;
                if (el && el.tagName === "SCRIPT") {
                    pluginScriptLoads.push(new Promise(resolve => {
                        el.addEventListener("load", resolve);
                        el.addEventListener("error", resolve); // a broken plugin must not stall the boot
                    }));
                }
            };
        }

        let s = document.createElement("script");
        s.src = script;
        document.body.appendChild(s);
        await new Promise(resolve => {
            s.onload = resolve;
        })
    }

    if (pluginScriptLoads.length > 0) {
        $oneLoaderGui.setHt("Waiting for " + pluginScriptLoads.length + " plugin scripts");
        window._logLine("Waiting for " + pluginScriptLoads.length + " plugin scripts to execute");
        await Promise.race([
            Promise.all(pluginScriptLoads),
            new Promise(resolve => setTimeout(resolve, 60000)) // never hang the boot outright
        ]);
        window._logLine("Plugin scripts settled");
    }

    await $modLoader.$runScripts("pre_window_onload", {});

    /*
     * Boot diagnostics.
     *
     * When the game throws before Graphics has finished initializing, SceneManager hands the
     * error to Graphics.printError, which itself throws ("Cannot read property 'getContext'
     * of undefined" in _clearUpperCanvas) because the canvases do not exist yet. That
     * secondary TypeError is what propagates out, so the original cause is lost. Record the
     * real error, plus any script that fails to load, before that happens.
     */
    window.addEventListener("error", function (e) {
        if (e.target && e.target.tagName === "SCRIPT") {
            window._logLine("[SCRIPT LOAD FAILED] " + (e.target.src || e.target._url || "unknown"));
        } else if (e.error) {
            window._logLine("[UNCAUGHT] " + (e.error.stack || e.error));
        }
    }, true);

    if (window.SceneManager && SceneManager.catchException) {
        const _oneloader_catchException = SceneManager.catchException;
        SceneManager.catchException = function (e) {
            window._logLine("[REAL BOOT ERROR] " + ((e && e.stack) ? e.stack : e));
            return _oneloader_catchException.call(this, e);
        };
    }

    if ($modLoader.isInTestMode) {
        $oneLoaderGui.setHt("Playtest: Giving the game time to load plugins.");
        $oneLoaderGui.setPbMax(5);
        $oneLoaderGui.pst("Because of that, this loading screen WILL stutter. Have patience.");

        for (let i = 0; i < 5; i++) {
            await new Promise(r => setTimeout(r, 1000));
            $oneLoaderGui.setPbCurr(i + 1);
        }
    }
    try {
        window.onload();
    } catch (e) {
        window._logLine("[GAME BOOT THREW] " + ((e && e.stack) ? e.stack : e));
        throw e;
    }

    $oneLoaderGui.container.style.opacity = 0;
}