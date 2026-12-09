import { get } from "svelte/store"
import { ensureDrawSettings } from "../components/draw/drawSettings"
import { getFirstActiveOutput, getFirstOutput, getOutputResolution } from "../components/helpers/output"
import { OutputHelper } from "../components/helpers/OutputHelper"
import { clearAll, clearSlide } from "../components/output/clear"
import { outputs, paintCache, serverData } from "../stores"
import { draw, drawSettings, drawTool } from "./../stores"

let justCleared: NodeJS.Timeout | null = null
let controllerStraightStart: { x: number; y: number } | null = null
let controllerStraightAxis: "x" | "y" | null = null

const PAINT_COLORS = new Set(["#ffffff", "#ff0000", "#ffff00"])
const PAINT_SIZES = new Set([5, 10, 20])

function getPaintSettings() {
    ensureDrawSettings("paint")
    const paint = get(drawSettings).paint || {}

    return {
        color: typeof paint.color === "string" ? paint.color : "#ffffff",
        size: typeof paint.size === "number" && Number.isFinite(paint.size) ? paint.size : 10,
        straight: paint.straight === true,
        link_to_slide: paint.link_to_slide === true
    }
}

function updatePaintSettings(update: any) {
    if (!update || typeof update.key !== "string") return

    drawSettings.update((all) => {
        if (!all.paint) all.paint = {}

        switch (update.key) {
            case "color":
                if (typeof update.value === "string" && PAINT_COLORS.has(update.value.toLowerCase())) {
                    all.paint.color = update.value.toLowerCase()
                }
                break
            case "size":
                if (typeof update.value === "number" && PAINT_SIZES.has(update.value)) all.paint.size = update.value
                break
            case "straight":
                if (typeof update.value === "boolean") all.paint.straight = update.value
                if (!update.value) {
                    controllerStraightStart = null
                    controllerStraightAxis = null
                }
                break
            case "link_to_slide":
                if (typeof update.value === "boolean") all.paint.link_to_slide = update.value
                break
        }

        return all
    })
}

export const receiveCONTROLLER = {
    ACTION: ({ data }: any) => {
        const actions: { [key: string]: () => void } = {
            next: () => OutputHelper.advanceOutputs("next"),
            previous: () => OutputHelper.advanceOutputs("previous"),
            clear: () => {
                if (justCleared) {
                    clearTimeout(justCleared)
                    justCleared = null
                    clearAll()
                    return
                }

                clearSlide()
                justCleared = setTimeout(() => (justCleared = null), 2000)
            },
            clear_painting: () => clearPainting()
        }

        if (data?.id && actions[data.id]) actions[data.id]()

        if (data?.id !== "clear" && justCleared) {
            clearTimeout(justCleared)
            justCleared = null
        }
    },
    FOCUS: ({ data, id }: any) => {
        if (!data?.offset) {
            draw.set(null)
            controllerStraightStart = null
            controllerStraightAxis = null
            if (data?.tool !== undefined) drawTool.set(data.tool || "focus")
            return
        }

        const outputId = getFirstActiveOutput()?.id || ""
        const resolution = getOutputResolution(outputId, get(outputs), true)
        data.offset.x *= resolution.width
        data.offset.y *= resolution.height

        const tool = data.tool || "focus"
        ensureDrawSettings(tool)
        const settings = get(drawSettings)[tool]

        if (tool === "paint" && settings?.straight) {
            if (!controllerStraightStart) {
                controllerStraightStart = { x: data.offset.x, y: data.offset.y }
            } else {
                const dx = Math.abs(data.offset.x - controllerStraightStart.x)
                const dy = Math.abs(data.offset.y - controllerStraightStart.y)

                if (!controllerStraightAxis && Math.max(dx, dy) >= 2) {
                    controllerStraightAxis = dx >= dy ? "x" : "y"
                }

                if (controllerStraightAxis === "x") data.offset.y = controllerStraightStart.y
                else if (controllerStraightAxis === "y") data.offset.x = controllerStraightStart.x
            }
        } else {
            controllerStraightStart = null
            controllerStraightAxis = null
        }

        if (settings && (tool === "pointer" || tool === "focus")) {
            data.offset.x -= settings.size / 2
            data.offset.y -= settings.size / 2
        }

        draw.set(data.offset)
        drawTool.set(tool)
    },
    GET_OUTPUT_ID: () => {
        return { channel: "GET_OUTPUT_ID", data: get(serverData)?.output_stream?.outputId || getFirstOutput()?.id }
    },
    GET_PAINT_SETTINGS: ({ id }: any) => {
        return { id, channel: "PAINT_SETTINGS", data: getPaintSettings(), send: true }
    },
    PAINT_SETTINGS: ({ data, id }: any) => {
        updatePaintSettings(data)
        const state = getPaintSettings()

        // Send the canonical state back to the requesting client. The Socket.IO IPC bridge
        // also supports an omitted id to broadcast, but sendData cannot safely fan out here.
        return { id, channel: "PAINT_SETTINGS", data: state, send: true }
    }
}

function clearPainting() {
    paintCache.set([])
    controllerStraightStart = null
    controllerStraightAxis = null

    drawSettings.update((a) => {
        if (!a.paint) a.paint = { color: "#ffffff", size: 10, threed: false, dots: false, hold: true }
        a.paint.clear = true
        return a
    })
    setTimeout(() => {
        drawSettings.update((a) => {
            if (a.paint?.clear) delete a.paint.clear
            return a
        })
    }, 50)
}
