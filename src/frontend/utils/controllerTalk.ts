import { get } from "svelte/store"
import { ensureDrawSettings } from "../components/draw/drawSettings"
import { getFirstActiveOutput, getFirstOutput, getOutputResolution } from "../components/helpers/output"
import { OutputHelper } from "../components/helpers/OutputHelper"
import { clearAll, clearSlide } from "../components/output/clear"
import { outputs, paintCache, serverData } from "../stores"
import { draw, drawSettings, drawTool } from "./../stores"

export const CONTROLLER_PAINT_COLORS = ["#ff0000", "#00ff00", "#0000ff"]
export const CONTROLLER_PAINT_SIZES = [10, 30, 60]

let justCleared: NodeJS.Timeout | null = null
const PAINT_COLORS = new Set(CONTROLLER_PAINT_COLORS)
const PAINT_SIZES = new Set(CONTROLLER_PAINT_SIZES)

const controllerStraightStrokes = new Map<string, {
    start: { x: number; y: number }
    axis: "x" | "y" | null
}>()

export function getControllerPaintSettings() {
    ensureDrawSettings("paint")
    const paint = get(drawSettings).paint || {}

    return {
        color: typeof paint.color === "string" ? paint.color : "#ffffff",
        size: typeof paint.size === "number" && Number.isFinite(paint.size) ? paint.size : 10,
        straight: paint.straight === true,
        link_to_slide: paint.link_to_slide === true
    }
}

function resetControllerStraightStroke(id: string) {
    if (id) controllerStraightStrokes.delete(id)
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
            resetControllerStraightStroke(id || "")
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
            const strokeId = id || "single-controller"
            let stroke = controllerStraightStrokes.get(strokeId)

            if (!stroke) {
                stroke = { start: { x: data.offset.x, y: data.offset.y }, axis: null }
                controllerStraightStrokes.set(strokeId, stroke)
            } else {
                const dx = Math.abs(data.offset.x - stroke.start.x)
                const dy = Math.abs(data.offset.y - stroke.start.y)

                if (!stroke.axis && Math.max(dx, dy) >= 2) stroke.axis = dx >= dy ? "x" : "y"
                if (stroke.axis === "x") data.offset.y = stroke.start.y
                else if (stroke.axis === "y") data.offset.x = stroke.start.x
            }
        } else {
            resetControllerStraightStroke(id || "")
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
        return { id, channel: "PAINT_SETTINGS", data: getControllerPaintSettings(), send: true }
    },
    PAINT_SETTINGS: ({ data }: any) => {
        updatePaintSettings(data)
        return { channel: "PAINT_SETTINGS", data: getControllerPaintSettings(), send: true }
    }
}

function clearPainting() {
    paintCache.set([])
    controllerStraightStrokes.clear()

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
