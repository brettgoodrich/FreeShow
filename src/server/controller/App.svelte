<script lang="ts">
    import { io } from "socket.io-client"
    import Icon from "../common/components/Icon.svelte"

    let socket = io()

    let outputId: string = ""

    socket.on("connect", () => {
        socket.emit("CONTROLLER", { channel: "GET_OUTPUT_ID" })
        socket.emit("CONTROLLER", { channel: "GET_PAINT_SETTINGS" })
    })

    let aspectRatio = 16 / 9
    let thumbnailBackground: string = ""

    socket.on("CONTROLLER", (msg) => {
        if (msg.channel !== "OUTPUT_FRAME") console.log("MESSAGE:", msg)
        switch (msg.channel) {
            case "OUTPUT_FRAME":
                thumbnailBackground = msg.data.frame || ""
                if (msg.data.width && msg.data.height) aspectRatio = msg.data.width / msg.data.height
                frameReceived = true
                break
            case "GET_OUTPUT_ID":
                outputId = msg.data
                break
            case "PAINT_SETTINGS":
                applyPaintSettings(msg.data)
                break
        }
    })

    let thumbnailInterval: any = null
    let frameReceived = true
    let lastFrameRequest = 0
    $: {
        if (thumbnailInterval) {
            clearInterval(thumbnailInterval)
            thumbnailInterval = null
        }
        if (draw) {
            requestThumbnail()
            thumbnailInterval = setInterval(requestThumbnail, mouseDown ? 150 : 800)
        }
    }

    function requestThumbnail() {
        if (!outputId || (!frameReceived && Date.now() - lastFrameRequest < 2000)) return
        frameReceived = false
        lastFrameRequest = Date.now()
        socket.emit("CONTROLLER", { channel: "OUTPUT_FRAME", data: { outputId, drawing: mouseDown } })
    }

    function sendAction(id: string) {
        socket.emit("CONTROLLER", { channel: "ACTION", data: { id } })

        if (justCleared) {
            clearTimeout(justCleared)
            justCleared = null
        } else if (id === "clear") {
            justCleared = setTimeout(() => (justCleared = null), 2000)
        }
    }

    let justCleared: any = null

    let draw = false
    let mouseDown = false
    function mousedown() {
        mouseDown = true
    }
    function mouseup() {
        if (!mouseDown) return
        mouseDown = false
        socket.emit("CONTROLLER", {
            channel: "FOCUS",
            data: { offset: null, tool: tool.toLowerCase() }
        })
    }

    let padElem: HTMLElement | undefined
    function mousemove(e: any) {
        if (!mouseDown || !padElem) return

        const elemRect = padElem.getBoundingClientRect()
        const x = (e.pageX ?? e.targetTouches[0].pageX) - elemRect.left
        const y = (e.pageY ?? e.targetTouches[0].pageY) - elemRect.top

        let offset = { x: x / elemRect.width, y: y / elemRect.height }
        offset = {
            x: Math.max(0, Math.min(offset.x, 1)),
            y: Math.max(0, Math.min(offset.y, 1))
        }

        socket.emit("CONTROLLER", {
            channel: "FOCUS",
            data: { offset, tool: tool.toLowerCase() }
        })
    }

    const tools: string[] = ["Focus", "Pointer", "Zoom", "Particles", "Paint"]
    let tool = "Focus"
    function changeTool(toolKey: string) {
        if (tool !== toolKey && mouseDown) mouseup()
        tool = toolKey
    }

    const paintColors = ["#ffffff", "#ff0000", "#ffff00"]
    const paintSizes = [5, 10, 20]
    let paintColor = "#ffffff"
    let paintSize = 10
    let paintStraight = false
    let paintLinkToSlide = false

    function applyPaintSettings(settings: any) {
        if (!settings || typeof settings !== "object") return
        if (typeof settings.color === "string") paintColor = settings.color
        if (typeof settings.size === "number" && Number.isFinite(settings.size)) paintSize = settings.size
        if (typeof settings.straight === "boolean") paintStraight = settings.straight
        if (typeof settings.link_to_slide === "boolean") paintLinkToSlide = settings.link_to_slide
    }

    function setPaintSetting(key: string, value: string | number | boolean) {
        socket.emit("CONTROLLER", { channel: "PAINT_SETTINGS", data: { key, value } })
    }

    // keyboard shortcuts
    function keydown(e: KeyboardEvent) {
        if ((e.target as HTMLElement)?.closest("textarea, input, select")) return

        if (e.key === " " || e.key.startsWith("Arrow") || e.key.startsWith("Page")) e.preventDefault()

        if ([" ", "ArrowRight", "PageDown"].includes(e.key)) sendAction("next")
        else if (["ArrowLeft", "PageUp"].includes(e.key)) sendAction("previous")
        else if (e.key === "Escape") sendAction("clear")
    }

    let windowHeight: number = 0
</script>

<svelte:window bind:innerHeight={windowHeight} on:keydown={keydown} on:mouseup={mouseup} on:touchend={mouseup} on:mousemove={mousemove} on:touchmove|preventDefault={mousemove} />

{#if draw}
    <div class="draw">
        <div class="tool-buttons" role="group" aria-label="Drawing tool">
            {#each tools as toolKey}
                <button
                    type="button"
                    class:selected={tool === toolKey}
                    aria-pressed={tool === toolKey}
                    title={toolKey}
                    on:click={() => changeTool(toolKey)}
                >
                    {toolKey}
                </button>
            {/each}
        </div>

        <div bind:this={padElem} class="pad" style="--aspect-ratio: {thumbnailBackground ? aspectRatio : 1}; aspect-ratio: var(--aspect-ratio);" on:mousedown={mousedown} on:touchstart|preventDefault={mousedown}>
            {#if thumbnailBackground}
                <div class="thumbnail">
                    <img src={thumbnailBackground} alt="" style="width: 100%;height: 100%;object-fit: fill;opacity: 0.5;" />
                </div>
            {/if}
        </div>

        {#if tool === "Paint"}
            <div class="paint-options" role="group" aria-label="Paint options">
                <div class="paint-group" role="group" aria-label="Paint colors">
                    {#each paintColors as color}
                        <button
                            type="button"
                            class="color-swatch"
                            class:active={paintColor.toLowerCase() === color}
                            style={`--swatch: ${color}`}
                            title={`Paint color ${color}`}
                            aria-label={`Paint color ${color}`}
                            aria-pressed={paintColor.toLowerCase() === color}
                            on:click={() => setPaintSetting("color", color)}
                        >
                            <span class="swatch" />
                        </button>
                    {/each}
                </div>

                <div class="paint-group" role="group" aria-label="Paint sizes">
                    {#each paintSizes as size}
                        <button
                            type="button"
                            class:active={paintSize === size}
                            title={`Paint size ${size}`}
                            aria-label={`Paint size ${size}`}
                            aria-pressed={paintSize === size}
                            on:click={() => setPaintSetting("size", size)}
                        >
                            <span class="size-dot" style={`--dot-size: ${size}px`} />
                        </button>
                    {/each}
                </div>

                <button
                    type="button"
                    class:active={paintStraight}
                    title="Straight paint"
                    aria-label="Straight paint"
                    aria-pressed={paintStraight}
                    on:click={() => setPaintSetting("straight", !paintStraight)}
                >
                    <span class="straight-icon" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    class:active={paintLinkToSlide}
                    title="Link paint to slide"
                    aria-label="Link paint to slide"
                    aria-pressed={paintLinkToSlide}
                    on:click={() => setPaintSetting("link_to_slide", !paintLinkToSlide)}
                >
                    <Icon id={paintLinkToSlide ? "controllerLink" : "controllerUnlink"} size={1.2} white />
                </button>
                <button type="button" class="clear-paint" title="Clear painting" aria-label="Clear painting" on:click={() => sendAction("clear_painting")}>
                    <Icon id="clear" size={1.2} white />
                </button>
            </div>
        {/if}
    </div>
{:else}
    <div class="controller">
        <button class="quart" on:click={() => sendAction("previous")}>
            <Icon id="previous" size={4} />
        </button>
        <button class="quart" on:click={() => sendAction("next")}>
            <Icon id="next" size={4} />
        </button>
        <button class="center" class:red={justCleared} on:click={() => sendAction("clear")}>
            <Icon id="clear" size={4} white />
        </button>
    </div>
{/if}

{#if windowHeight < 300}
    <div class="toggle-single">
        <button on:click={() => (draw = !draw)} title="Toggle draw mode" aria-label="Toggle draw mode">
            <Icon id={draw ? "pad" : "draw"} size={2} white />
        </button>
    </div>
{:else}
    <div class="toggles">
        <button on:click={() => (draw = false)} class="noright" style={draw ? "background-color: var(--primary-darker);" : ""} aria-label="Controller pad">
            <Icon id="pad" size={2.5} white={draw === true} />
        </button>
        <button on:click={() => (draw = true)} class="noleft" style={draw ? "" : "background-color: var(--primary-darker);"} aria-label="Draw controls">
            <Icon id="draw" size={2.5} white={draw === false} />
        </button>
    </div>
{/if}

<style>
    :global(*) {
        margin: 0;
        padding: 0;
        box-sizing: border-box;
        user-select: none;
        outline-offset: -4px;
        outline-color: var(--secondary);
    }

    :global(html) { height: 100%; }
    :global(body) {
        background-color: var(--primary);
        color: var(--text);
        -webkit-tap-highlight-color: transparent;
        font-family: system-ui;
        font-size: 1.5em;
        height: 100%;
    }

    :root {
        --primary: #242832;
        --primary-lighter: #2f3542;
        --primary-darker: #191923;
        --primary-darkest: #12121c;
        --text: #f0f0ff;
        --textInvert: #131313;
        --secondary: #f0008c;
        --secondary-opacity: rgba(240, 0, 140, 0.5);
        --secondary-text: #f0f0ff;
        --hover: rgb(255 255 255 / 0.05);
        --focus: rgb(255 255 255 / 0.1);
        --navigation-width: 300px;
    }

    :global(svg.white) { fill: var(--text) !important; }
    .toggle-single { position: absolute; bottom: 10px; left: 10px; z-index: 10; }
    .toggle-single button {
        width: 35px; height: 35px; padding: 5px; border-radius: 5px;
        background-color: var(--primary-darkest); display: flex; align-items: center; justify-content: center;
    }

    .toggles {
        position: absolute; bottom: 50px; left: 50%; transform: translateX(-50%);
        width: 80vw; display: flex;
    }
    .toggles button {
        padding: 10px; color: var(--text); width: 100%; text-transform: uppercase;
        font-size: 0.8em; border-radius: 5px; display: flex; justify-content: center;
    }
    .toggles .noleft { border-top-left-radius: 0; border-bottom-left-radius: 0; }
    .toggles .noright { border-top-right-radius: 0; border-bottom-right-radius: 0; }

    .draw {
        position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
        display: flex; flex-direction: column; align-items: center; gap: 10px; width: min(96vw, 560px);
    }
    .tool-buttons {
        display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 4px; width: min(90vw, 560px);
    }
    .tool-buttons button {
        min-width: 0; min-height: 42px; padding: 8px 3px; overflow: hidden; white-space: nowrap;
        text-overflow: ellipsis; font-size: clamp(0.65rem, 2.8vw, 0.9rem); color: var(--text);
        font-weight: 600; border: 1px solid transparent; touch-action: manipulation;
    }
    .tool-buttons button.selected { background-color: var(--secondary); color: var(--secondary-text); border-color: var(--text); }
    .tool-buttons button:focus-visible, .paint-options button:focus-visible { outline: 2px solid var(--secondary); outline-offset: 2px; }

    .pad {
        height: min(55vw, calc(90vw / var(--aspect-ratio, 1))); width: min(90vw, calc(90vw * var(--aspect-ratio, 1)));
        border-radius: 5px; background-color: var(--primary-darkest); touch-action: none; align-self: center; position: relative;
    }
    .thumbnail { pointer-events: none; position: absolute; top: 0; left: 0; width: 100%; height: 100%; }

    .paint-options {
        display: flex; align-items: center; justify-content: center; width: min(90vw, 560px); gap: 5px;
    }
    .paint-group { display: flex; align-items: center; gap: 4px; }
    .paint-options button, .paint-group button {
        width: 42px; height: 42px; flex: 0 0 42px; padding: 5px; color: var(--text); touch-action: manipulation;
    }
    .paint-options button.active, .paint-group button.active { background-color: var(--secondary); box-shadow: inset 0 0 0 1px var(--secondary-text); }
    .color-swatch { background-color: var(--primary-darkest); }
    .color-swatch .swatch {
        width: 22px; height: 22px; border-radius: 50%; background: var(--swatch);
        border: 2px solid rgb(255 255 255 / 0.75); box-shadow: 0 0 0 1px rgb(0 0 0 / 0.45);
    }
    .paint-options .size-dot {
        display: block; width: min(var(--dot-size), 24px); height: min(var(--dot-size), 24px);
        max-width: 24px; max-height: 24px; border-radius: 50%; background: var(--text);
    }
    .straight-icon { width: 20px; height: 2px; border-radius: 1px; background: currentColor; transform: rotate(-35deg); }
    .paint-options .clear-paint { margin-left: 3px; }

    .controller {
        position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
        height: min(80vw, 70vh); width: min(80vw, 70vh); border-radius: 50%; overflow: hidden;
    }
    .quart { position: absolute; height: 100%; width: 50%; }
    .quart:nth-child(1) { top: 0; left: 0; border-inline-end: 4px solid var(--primary); }
    .quart:nth-child(1) :global(svg) { transform: translate(-40%); }
    .quart:nth-child(2) { top: 0; left: 50%; border-inline-start: 4px solid var(--primary); }
    .quart:nth-child(2) :global(svg) { transform: translate(40%); }
    .center {
        height: 40%; width: 40%; position: absolute; top: 30%; inset-inline-start: 30%;
        border-radius: 50%; text-align: center; border: 8px solid var(--primary);
    }
    button {
        display: flex; align-items: center; justify-content: center; border: none; cursor: pointer;
        padding: 5px; border-radius: 5px; background-color: var(--primary-darkest); transition: background-color 0.1s;
    }
    button:active { background: var(--primary-lighter); }
    button.red { background-color: #4d0d15; }

    @media only screen and (min-width: 800px) { .controller { height: min(80vw, 70vh); width: min(80vw, 70vh); } }
    @media only screen and (min-width: 620px) { .pad { height: min(55vh, calc(90vw / var(--aspect-ratio, 1))); } }
    @media (max-height: 700px) {
        .controller { top: 45%; height: 75vmin; width: 75vmin; }
        .controller :global(svg) { width: 2.5rem !important; height: 2.5rem !important; min-width: 2.5rem !important; }
        .draw { top: 45%; gap: 6px; }
        .pad { height: min(40vh, calc(90vw / var(--aspect-ratio, 1))); }
        .toggles { bottom: 20px; height: 35px; width: 80vw; }
        .toggles button { padding: 5px; font-size: 0.7em; }
        .toggles :global(svg) { height: 1.5rem; width: 1.5rem !important; min-width: 1.5rem !important; }
    }
    @media (min-width: 600px) and (max-height: 700px) {
        .controller { height: 70vmin; width: 70vmin; }
        .controller :global(svg) { width: 3.5rem !important; height: 3.5rem !important; min-width: 3.5rem !important; }
        .pad { height: min(45vh, calc(90vw / var(--aspect-ratio, 1))); }
        .toggles { width: 60vw; }
    }
    @media (max-height: 299px) {
        .controller { top: 50%; height: 93vmin; width: 93vmin; }
        .controller :global(svg) { width: 3rem !important; height: 3rem !important; min-width: 3rem !important; }
        .quart:nth-child(1) { border-inline-end: 3px solid var(--primary); }
        .quart:nth-child(2) { border-inline-start: 3px solid var(--primary); }
        .center { border: 6px solid var(--primary); }
        .draw { top: 50%; gap: 3px; }
        .pad { height: min(50vh, calc(90vw / var(--aspect-ratio, 1))); }
        .tool-buttons button, .paint-options button, .paint-group button { min-height: 34px; height: 34px; flex-basis: 34px; }
        .paint-options { gap: 2px; }
    }
    @media (max-width: 430px) {
        .paint-options, .tool-buttons { width: 96vw; }
        .paint-options { gap: 3px; }
        .paint-options button, .paint-group button { width: 38px; height: 38px; flex-basis: 38px; }
    }
</style>
