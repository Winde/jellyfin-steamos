-- jellyfin.lua - TV-first mpv player UI for the Jellyfin desktop app.
-- Everything is drawn as ASS at the size of the mpv window; there are no
-- external assets. The control bar mirrors the Web player: back, play/pause,
-- subtitles, audio and speed, navigated with a d-pad and activated with A or a
-- mouse click. The canvas is the window size (not a stretched 1920x1080), so
-- icons and type keep their shape on wide or tall screens.

local utils = require 'mp.utils'

-- main writes capability and response as native objects, which the "string"
-- observer receives as JSON text. Some mpv builds hand back that text still
-- quoted; parse once more so either shape reaches the table guard below.
local function parse_user_data(value)
    local data = utils.parse_json(value)
    if type(data) == "string" then data = utils.parse_json(data) end
    return type(data) == "table" and data or nil
end

local HIDE_DELAY = 4
local LOAD_TIMEOUT = 20
local VOLUME_FLASH = 1.7
local HOLD_DELAY = 0.35
local HOLD_TICK = 0.09
local SEEK_STEP = 10
local SEEK_JUMP = 60

-- All sizes below are in 1080p units and multiplied by the window height.
local SIDE = 54
local TOP = 35
local BTN_H = 59
local BTN_GAP = 13.5
local BTN_PAD = 18.9
local ICON = 32.4
local LABEL = 15
local TITLE = 21
local SUBTITLE = 15.6
local BAR_H = 6.75
local BAR_CY = 25.5         -- above the button row
local TIME_W = 78.3
local TIME_GAP = 18.9
local TIME_SIZE = 14.2
local BOTTOM = 37.8
local MENU_W = 486
local MENU_PAD = 10.8
local MENU_ROW = 47.6

-- Online search modal, in the Web player's dialog proportions.
local MODAL_W = 880
local MODAL_MAX_H = 720
local MODAL_PAD_X = 24
local MODAL_PAD_Y = 22
local MODAL_RADIUS = 20
local MODAL_TITLE = 24
local MODAL_SUB = 15
local CHIP_H = 30
local CHIP_GAP = 8
local CHIP_PAD = 13
local CHIP_FONT = 13.2
local RESULT_H = 58
local RESULT_GAP = 6
local RESULT_PAD_X = 14
local RESULT_PAD_Y = 11
local RESULT_NAME = 16
local RESULT_META = 12.4
local MODAL_FOOTER = 12.4

local C = {
    white   = "FFFFFF",
    muted   = "B3A198", -- #98A1B3
    text    = "E5DCD8", -- #D8DCE5
    title   = "F0EAE7", -- #E7EAF0
    fg      = "F8F5F3", -- #F3F5F8
    subtitle = "DED4CF", -- #CFD4DE
    accent  = "DCA400", -- #00A4DC, ASS is BGR
    warning = "20B0FF", -- #FFB020
    error   = "A29AFF", -- #FF9AA2
    line    = "3A2F2A", -- #2A2F3A
    black   = "000000",
    panel   = "150F0C", -- #0C0F15
}

local state = "idle" -- idle | loading | playing | error
local title = ""
local time_pos = 0
local duration = nil
local paused = false
local aid = "no"
local sid = "no"
local tracks = {}
local subtitle_labels = {}
local hdr_label = nil
local volume = 100
local volume_until = 0
local controls_visible = false
local focus_bar = false
local focus_index = 2
local speed = 1
local menu = nil -- { kind = "subs"|"audio"|"speed"|"online", entries = {...}, index = n }
local can_download = false
local notice = nil -- { text = "...", expires = seconds }
local online_id = 0
local online_languages = {}
local online_language = nil
local scrub = nil -- { at = seconds } while the timeline marker is being moved
local seek_hold = nil -- { dir, started, holding, since, anchor, base, target, resume }
local seek_flash = nil -- { dir, delta, target, expires }
local last_osd = nil
local last_mouse_x, last_mouse_y = nil, nil
local hide_timer, load_timer
local render, show_controls, schedule_hide, cancel_hide, seek_timer

local FOCUS_ORDER = { "back", "play", "subs", "audio", "speed" }
local SPEEDS = { 0.75, 1, 1.25, 1.5, 2 }

-- Window-sized canvas ---------------------------------------------------------

local L = { w = 1920, h = 1080, s = 1 }

local function layout()
    local d = mp.get_property_native("osd-dimensions")
    local w = d and d.w or mp.get_property_number("osd-width") or 1920
    local h = d and d.h or mp.get_property_number("osd-height") or 1080
    if not w or not h or w < 2 or h < 2 then w, h = 1920, 1080 end
    L.w, L.h = w, h
    L.s = h / 1080
    L.side = SIDE * L.s
    L.top = TOP * L.s
    L.btn_h = BTN_H * L.s
    L.btn_pad = BTN_PAD * L.s
    L.icon = ICON * L.s
    L.label = LABEL * L.s
    L.title = TITLE * L.s
    L.subtitle = SUBTITLE * L.s
    L.bar_h = BAR_H * L.s
    L.bar_cy = BAR_CY * L.s
    L.time_w = TIME_W * L.s
    L.time_gap = TIME_GAP * L.s
    L.time_size = TIME_SIZE * L.s
    L.bottom = BOTTOM * L.s
    L.menu_w = MENU_W * L.s
    L.menu_pad = MENU_PAD * L.s
    L.menu_row = MENU_ROW * L.s
    L.modal_max_w = math.min(MODAL_W * L.s, L.w * 0.92)
    L.modal_max_h = math.min(MODAL_MAX_H * L.s, L.h * 0.76)
    L.modal_pad_x = MODAL_PAD_X * L.s
    L.modal_pad_y = MODAL_PAD_Y * L.s
    L.modal_radius = MODAL_RADIUS * L.s
    L.modal_title = MODAL_TITLE * L.s
    L.modal_sub = MODAL_SUB * L.s
    L.chip_h = CHIP_H * L.s
    L.chip_gap = CHIP_GAP * L.s
    L.chip_pad = CHIP_PAD * L.s
    L.chip_font = CHIP_FONT * L.s
    L.result_h = RESULT_H * L.s
    L.result_gap = RESULT_GAP * L.s
    L.result_pad_x = RESULT_PAD_X * L.s
    L.result_pad_y = RESULT_PAD_Y * L.s
    L.result_name = RESULT_NAME * L.s
    L.result_meta = RESULT_META * L.s
    L.modal_footer = MODAL_FOOTER * L.s
    L.ctrl_y = L.h - L.bottom - L.btn_h
    L.bar_cy = L.ctrl_y - L.bar_cy
end

local function now()
    return mp.get_time()
end

-- Keep subtitles clear of the control bar while it is up; the Web player's
-- cues sit above its chrome. mpv's sub-pos is a percentage of the video area.
local SUB_POS_VISIBLE = 80
local SUB_POS_HIDDEN = 88
local function set_sub_pos(value)
    local cur = mp.get_property_number("sub-pos")
    if not cur or math.abs(cur - value) > 0.05 then
        pcall(mp.set_property_number, "sub-pos", value)
    end
end

local function a(opacity)
    return math.max(0, math.min(255, math.floor((1 - opacity) * 255 + 0.5)))
end

-- mpv's escape-ass inserts a word joiner after a literal backslash so that
-- the following character cannot be interpreted as an ASS escape. Opening
-- braces are escaped as well; with no unescaped { there can be no overrides.
local WJ = "\226\129\160"
local function esc(s)
    s = tostring(s or ""):gsub("[\r\n\t]+", " ")
    s = s:gsub("\\", "\\" .. WJ)
    s = s:gsub("{", "\\{")
    return s
end

local function trunc(s, n)
    s = tostring(s or "")
    if utf8 and utf8.len then
        local ok, len = pcall(utf8.len, s)
        if ok and len and len > n then
            local off = utf8.offset(s, n + 1)
            if off then return s:sub(1, off - 1) .. "…" end
        end
    end
    return s
end

-- ASS has no text measurement, so approximate DejaVu Sans advance widths.
-- Over-estimate rather than under-estimate: an over-long row wraps in libass
-- and overlaps the next one. Multi-byte characters count as one em.
local function glyph_width(ch, size)
    local first = ch:byte(1)
    if first and first >= 128 then return size end
    if ch == " " then return size * 0.3 end
    if ch == "m" or ch == "w" or ch == "M" or ch == "W" then return size * 0.85 end
    if ch == "i" or ch == "l" or ch == "I" or ch == "j" or ch == "t" or ch == "f" then
        return size * 0.3
    end
    if ch:match("%u") then return size * 0.7 end
    if ch:match("%d") then return size * 0.64 end
    if ch:match("[%.,:;'!|]") then return size * 0.28 end
    if ch:match("[%(%)%[%]%-_/\\]") then return size * 0.4 end
    return size * 0.58
end

local function text_width(s, size)
    s = tostring(s or "")
    local total, i = 0, 1
    while i <= #s do
        local first = s:byte(i)
        local len = 1
        if first >= 240 then len = 4
        elseif first >= 224 then len = 3
        elseif first >= 192 then len = 2 end
        total = total + glyph_width(s:sub(i, i + len - 1), size)
        i = i + len
    end
    return total
end

local function fit_text(s, max_width, size, bold)
    s = tostring(s or "")
    local factor = bold and 1.08 or 1
    if text_width(s, size) * factor <= max_width then return s end
    local limit = max_width - text_width("…", size) * factor
    if limit <= 0 then return "…" end
    local total, cut, i = 0, 0, 1
    while i <= #s do
        local first = s:byte(i)
        local len = 1
        if first >= 240 then len = 4
        elseif first >= 224 then len = 3
        elseif first >= 192 then len = 2 end
        local w = glyph_width(s:sub(i, i + len - 1), size) * factor
        if total + w > limit then break end
        total = total + w
        cut = i + len - 1
        i = cut + 1
    end
    if cut < 1 then return "…" end
    return s:sub(1, cut) .. "…"
end

local function wrap_text(s, max_width, size, max_lines)
    s = tostring(s or ""):gsub("%s+", " ")
    local lines, line, i = {}, "", 1
    while i <= #s do
        local space = s:find(" ", i, true)
        local word = s:sub(i, (space or #s + 1) - 1)
        local candidate = line == "" and word or (line .. " " .. word)
        if line ~= "" and text_width(candidate, size) > max_width then
            lines[#lines + 1] = line
            if #lines == max_lines then
                lines[max_lines] = fit_text(line .. " " .. s:sub(i), max_width, size)
                return lines
            end
            line = ""
        else
            line = candidate
            i = (space or #s) + 1
        end
    end
    if line ~= "" then lines[#lines + 1] = line end
    if #lines == 0 then lines[1] = "" end
    return lines
end

local function fmt_time(t)
    if type(t) ~= "number" or t ~= t or t < 0 then return "--:--" end
    local s = math.floor(t)
    local h = math.floor(s / 3600)
    local m = math.floor((s % 3600) / 60)
    local sec = s % 60
    if h > 0 then return string.format("%d:%02d:%02d", h, m, sec) end
    return string.format("%d:%02d", m, sec)
end

-- Held seeks speed up in gears, in seconds of media per second of holding.
-- Keep in step with src/renderer/src/player/seek.ts.
local SCRUB_GEARS = {
    { at = 0, speed = 60 },
    { at = 0.9, speed = 180 },
    { at = 1.9, speed = 600 },
    { at = 3.2, speed = 1800 },
}

local function scrub_distance(elapsed)
    if elapsed <= 0 then return 0 end
    local total = 0
    for i = 1, #SCRUB_GEARS do
        local gear = SCRUB_GEARS[i]
        if elapsed <= gear.at then break end
        local next_at = SCRUB_GEARS[i + 1] and SCRUB_GEARS[i + 1].at or elapsed
        total = total + (math.min(elapsed, next_at) - gear.at) * gear.speed
    end
    return total
end

local function clamp_time(value)
    local d = duration
    if not d or d <= 0 then return math.max(0, value) end
    return math.max(0, math.min(d, value))
end

local function speed_label()
    if math.abs(speed - 1) < 0.001 then return "1×" end
    return string.format("%g×", speed)
end

local function split_title(s)
    s = tostring(s or "")
    local a1, b1 = s:match("^(.-) %· (.*)$")
    if a1 and a1 ~= "" and b1 and b1 ~= "" then return a1, b1 end
    return s, nil
end

local function find_track(id, kind)
    if id == nil or id == false or tostring(id) == "no" then return nil end
    for _, tr in ipairs(tracks) do
        if (not kind or tr.type == kind) and tostring(tr.id) == tostring(id) then
            return tr
        end
    end
    return nil
end

local function track_desc(tr)
    if not tr then return nil end
    if tr.type == "sub" then
        local label = subtitle_labels[tostring(tr.id)]
        if label and label ~= "" then return trunc(label, 70) end
        local mpv_title = tostring(tr.title or "")
        if mpv_title ~= "" then return trunc(mpv_title, 70) end
    end
    local bits = {}
    local lang = tostring(tr.lang or "")
    if lang ~= "" and lang:lower() ~= "und" then bits[#bits + 1] = lang:upper() end
    local name = tostring(tr.title or "")
    if name ~= "" and name:lower() ~= lang:lower() then bits[#bits + 1] = name end
    local codec = tostring(tr.codec or "")
    if codec ~= "" then bits[#bits + 1] = codec:upper() end
    if #bits == 0 then bits[1] = "Track " .. tostring(tr.id or "?") end
    return trunc(table.concat(bits, " · "), 70)
end

local function set_hdr(vp)
    hdr_label = nil
    if type(vp) ~= "table" then return end
    local gamma = tostring(vp.gamma or ""):lower()
    local prim = vp.primaries
    if type(prim) == "table" then prim = table.concat(prim, " ") end
    prim = tostring(prim or ""):lower()
    if gamma == "pq" then
        hdr_label = "HDR"
    elseif gamma == "hlg" then
        hdr_label = "HLG"
    elseif prim:find("bt.2020", 1, true) or prim:find("bt2020", 1, true) then
        hdr_label = "HDR"
    end
end

-- ASS drawing helpers ---------------------------------------------------------

local function rect(out, x, y, w, h, color, alpha)
    if w <= 0 or h <= 0 then return end
    out[#out + 1] = string.format(
        "{\\an7\\pos(0,0)\\p1\\bord0\\shad0\\1c&H%s&\\1a&H%02X&}m %d %d l %d %d %d %d %d %d{\\p0}",
        color, alpha or 0, x, y, x + w, y, x + w, y + h, x, y + h)
end

local function round_path(x, y, w, h, r)
    r = math.max(0, math.min(r, w / 2, h / 2))
    local pts = {}
    local function add(px, py)
        pts[#pts + 1] = string.format("%.1f %.1f", px, py)
    end
    add(x + r, y)
    for i = 1, 6 do
        local ang = math.rad(-90 + i * 15)
        add(x + w - r + math.cos(ang) * r, y + r + math.sin(ang) * r)
    end
    for i = 1, 6 do
        local ang = math.rad(i * 15)
        add(x + w - r + math.cos(ang) * r, y + h - r + math.sin(ang) * r)
    end
    for i = 1, 6 do
        local ang = math.rad(90 + i * 15)
        add(x + r + math.cos(ang) * r, y + h - r + math.sin(ang) * r)
    end
    for i = 1, 6 do
        local ang = math.rad(180 + i * 15)
        add(x + r + math.cos(ang) * r, y + r + math.sin(ang) * r)
    end
    return "m " .. pts[1] .. " l " .. table.concat(pts, " l ", 2, #pts)
end

local function roundrect(out, x, y, w, h, r, color, alpha)
    if w <= 0 or h <= 0 then return end
    out[#out + 1] = string.format(
        "{\\an7\\pos(0,0)\\p1\\bord0\\shad0\\1c&H%s&\\1a&H%02X&}%s{\\p0}",
        color, alpha or 0, round_path(x, y, w, h, r))
end

local function roundrect_outline(out, x, y, w, h, r, color, thickness)
    if w <= 0 or h <= 0 then return end
    out[#out + 1] = string.format(
        "{\\an7\\pos(0,0)\\p1\\bord%.1f\\shad0\\1a&HFF&\\3c&H%s&\\3a&H00&}%s{\\p0}",
        thickness, color, round_path(x, y, w, h, r))
end

local function poly(out, pts, color)
    local body = {}
    for i = 1, #pts, 2 do
        body[#body + 1] = string.format("%.1f %.1f", pts[i], pts[i + 1])
    end
    out[#out + 1] = string.format(
        "{\\an7\\pos(0,0)\\p1\\bord0\\shad0\\1c&H%s&}m %s{\\p0}",
        color, table.concat(body, " l "))
end

local function line(out, x1, y1, x2, y2, t, color)
    local dx, dy = x2 - x1, y2 - y1
    local len = math.sqrt(dx * dx + dy * dy)
    if len <= 0 then return end
    local nx, ny = -dy / len * t / 2, dx / len * t / 2
    poly(out, {
        x1 + nx, y1 + ny, x2 + nx, y2 + ny,
        x2 - nx, y2 - ny, x1 - nx, y1 - ny
    }, color)
end

local function ring(out, cx, cy, r, t, a0, a1, color)
    local steps = 20
    local pts = {}
    local function add(px, py)
        pts[#pts + 1] = px
        pts[#pts + 1] = py
    end
    for i = 0, steps do
        local ang = math.rad(a0 + (a1 - a0) * i / steps)
        add(cx + math.cos(ang) * (r + t / 2), cy + math.sin(ang) * (r + t / 2))
    end
    for i = steps, 0, -1 do
        local ang = math.rad(a0 + (a1 - a0) * i / steps)
        add(cx + math.cos(ang) * (r - t / 2), cy + math.sin(ang) * (r - t / 2))
    end
    poly(out, pts, color)
end

local function text(out, body, x, y, an, size, color, bold)
    local s = string.format(
        "{\\an%d\\pos(%d,%d)\\fnDejaVu Sans\\fs%d\\c&H%s&\\bord0\\shad0",
        an, math.floor(x + 0.5), math.floor(y + 0.5), math.floor(size + 0.5), color)
    if bold then s = s .. "\\b1" end
    out[#out + 1] = s .. "}" .. body
end

-- Web player chrome: a black scrim that fades out from the top (24% of the
-- height) and in toward the bottom (from 66%). One scanline per row keeps the
-- ramp smooth instead of the coarse bands a few big rectangles produce.
local function scrim(out)
    local top = math.floor(L.h * 0.24)
    for y = 0, top - 1 do
        rect(out, 0, y, L.w, 1, C.black, a(0.62 * (1 - y / top)))
    end
    local from = math.floor(L.h * 0.66)
    local span = L.h - from
    for y = from, L.h - 1 do
        rect(out, 0, y, L.w, 1, C.black, a(0.78 * (y - from) / span))
    end
end

-- Icons -----------------------------------------------------------------------

local function cap(out, x, y, d, color)
    roundrect(out, x - d / 2, y - d / 2, d, d, d / 2, color, 0)
end

local function icon_back(out, cx, cy)
    local w, h, t = 11 * L.s, 19 * L.s, 3.6 * L.s
    line(out, cx + w / 2, cy - h / 2, cx - w / 2, cy, t, C.white)
    line(out, cx - w / 2, cy, cx + w / 2, cy + h / 2, t, C.white)
    cap(out, cx + w / 2, cy - h / 2, t, C.white)
    cap(out, cx - w / 2, cy, t, C.white)
    cap(out, cx + w / 2, cy + h / 2, t, C.white)
end

local function icon_play(out, cx, cy)
    local w, h = 15 * L.s, 19 * L.s
    poly(out, { cx - w / 2, cy - h / 2, cx + w / 2, cy, cx - w / 2, cy + h / 2 }, C.white)
    cap(out, cx - w / 2, cy - h / 2, 2.2 * L.s, C.white)
    cap(out, cx + w / 2, cy, 2.2 * L.s, C.white)
    cap(out, cx - w / 2, cy + h / 2, 2.2 * L.s, C.white)
end

local function icon_pause(out, cx, cy)
    local bw, bh, gap = 7 * L.s, 21 * L.s, 7 * L.s
    local x = cx - (bw * 2 + gap) / 2
    roundrect(out, x, cy - bh / 2, bw, bh, 1.6 * L.s, C.white, 0)
    roundrect(out, x + bw + gap, cy - bh / 2, bw, bh, 1.6 * L.s, C.white, 0)
end

local function icon_cc(out, cx, cy, color)
    local w, h = 26 * L.s, 19 * L.s
    roundrect(out, cx - w / 2, cy - h / 2, w, h, 4 * L.s, color, 0)
    text(out, "CC", cx, cy + 0.5 * L.s, 5, 15.5 * L.s, C.panel, true)
end

local function icon_audio(out, cx, cy)
    local r, t = 11 * L.s, 3.4 * L.s
    ring(out, cx, cy + 2 * L.s, r, t, 180, 360, C.white)
    local cw, ch = 7 * L.s, 12 * L.s
    roundrect(out, cx - r - cw / 2, cy + 1 * L.s, cw, ch, 2.4 * L.s, C.white, 0)
    roundrect(out, cx + r - cw / 2, cy + 1 * L.s, cw, ch, 2.4 * L.s, C.white, 0)
end

local function icon_speed(out, cx, cy)
    local r, t = 11.5 * L.s, 3.2 * L.s
    ring(out, cx, cy + 1.5 * L.s, r, t, 150, 390, C.white)
    line(out, cx, cy + 1.5 * L.s, cx + 7 * L.s, cy - 6.5 * L.s, 3 * L.s, C.white)
    roundrect(out, cx - 2.6 * L.s, cy - 1.1 * L.s, 5.2 * L.s, 5.2 * L.s, 2.6 * L.s, C.white, 0)
end

-- Control bar -----------------------------------------------------------------

local function control_rects()
    local h = L.btn_h
    local y = L.ctrl_y
    local w_back = 72 * L.s
    local w_play = 76 * L.s
    local w_subs = 106 * L.s
    local w_audio = 72 * L.s
    local w_speed = 100 * L.s
    local gap = BTN_GAP * L.s
    local right = L.w - L.side
    local speed_x = right - w_speed
    local audio_x = speed_x - gap - w_audio
    local subs_x = audio_x - gap - w_subs
    return {
        { id = "back",  x = L.side, y = y, w = w_back, h = h },
        { id = "play",  x = (L.w - w_play) / 2, y = y, w = w_play, h = h },
        { id = "subs",  x = subs_x, y = y, w = w_subs, h = h },
        { id = "audio", x = audio_x, y = y, w = w_audio, h = h },
        { id = "speed", x = speed_x, y = y, w = w_speed, h = h },
    }
end

local function focus_id()
    return FOCUS_ORDER[focus_index] or "play"
end

local function focus_to(id)
    for i, value in ipairs(FOCUS_ORDER) do
        if value == id then
            focus_index = i
            focus_bar = true
            return
        end
    end
end

local function draw_pill(out, b, focused, primary)
    local radius = b.h / 2
    if focused then
        local ring_t = 3.75 * L.s
        local offset = 1.9 * L.s
        roundrect(out, b.x, b.y, b.w, b.h, radius, C.accent, a(0.24))
        roundrect_outline(out, b.x - offset, b.y - offset, b.w + offset * 2,
            b.h + offset * 2, radius + offset, C.accent, ring_t)
    else
        roundrect(out, b.x, b.y, b.w, b.h, radius, C.white,
            primary and a(0.16) or a(0.08))
    end
end

local function draw_icon_button(out, id, b)
    local cx, cy = b.x + b.w / 2, b.y + b.h / 2
    if id == "back" then
        icon_back(out, cx, cy)
    elseif id == "play" then
        if paused then icon_play(out, cx, cy) else icon_pause(out, cx, cy) end
    elseif id == "audio" then
        icon_audio(out, cx, cy)
    end
end

local function draw_labeled_button(out, b, label, caption_on)
    local cy = b.y + b.h / 2
    icon_cc(out, b.x + L.btn_pad + L.icon / 2, cy, caption_on and C.accent or C.white)
    local color = caption_on and C.accent or C.white
    text(out, label, b.x + L.btn_pad + L.icon + 10.8 * L.s + (b.w - (L.btn_pad + L.icon + 10.8 * L.s + L.btn_pad)) / 2,
        cy + 0.5, 5, L.label, color, true)
end

local function draw_controls(out)
    local focused_id = focus_bar and focus_id() or nil
    local captions = sid ~= nil
        and tostring(sid) ~= "no"
        and tostring(sid) ~= "false"
        and tostring(sid) ~= "auto"
    for _, b in ipairs(control_rects()) do
        draw_pill(out, b, focused_id == b.id, b.id == "play")
        if b.id == "subs" then
            draw_labeled_button(out, b, captions and "On" or "Off", captions)
        elseif b.id == "speed" then
            local cy = b.y + b.h / 2
            icon_speed(out, b.x + L.btn_pad + L.icon / 2, cy)
            text(out, speed_label(),
                b.x + L.btn_pad + L.icon + 10.8 * L.s + (b.w - (L.btn_pad + L.icon + 10.8 * L.s + L.btn_pad)) / 2,
                cy + 0.5, 5, L.label, C.white, true)
        else
            draw_icon_button(out, b.id, b)
        end
    end
end

local function draw_progress(out)
    local time_w = L.time_w
    local gap = L.time_gap
    local bar_w = L.w - L.side * 2 - time_w * 2 - gap * 2
    local bar_x = L.side
    local bar_y = L.bar_cy - L.bar_h / 2
    local pct = 0
    if duration and duration > 0 and time_pos then
        pct = math.max(0, math.min(1, time_pos / duration))
    end
    -- The marker being dragged: the scrub target, or where a held seek is
    -- heading. The fill stays on the real position, as in the Web player.
    local target = nil
    if scrub then
        target = scrub.at
    elseif seek_flash and now() < seek_flash.expires then
        target = seek_flash.target
    end
    local target_pct = nil
    if target and duration and duration > 0 then
        target_pct = math.max(0, math.min(1, target / duration))
    end

    roundrect(out, bar_x, bar_y, bar_w, L.bar_h, L.bar_h / 2, C.white, a(0.22))
    local fill = math.floor(bar_w * pct + 0.5)
    if fill > 0 then
        roundrect(out, bar_x, bar_y, math.max(L.bar_h, fill), L.bar_h, L.bar_h / 2, C.accent, 0)
    end
    if target_pct then
        local from = math.min(pct, target_pct)
        local to = math.max(pct, target_pct)
        local width = bar_w * (to - from)
        if width > 0 then
            roundrect(out, bar_x + bar_w * from, bar_y, width, L.bar_h, L.bar_h / 2, C.white, a(0.7))
        end
        cap(out, bar_x + bar_w * target_pct, L.bar_cy, 13 * L.s, C.white)
    end

    text(out, fmt_time(target or time_pos or 0), bar_x + bar_w + gap, L.bar_cy + 0.5,
        4, L.time_size, target and C.accent or C.title)
    text(out, fmt_time(duration), L.w - L.side, L.bar_cy + 0.5,
        6, L.time_size, C.muted)
end

-- The "+1:30" pill above the bar while a seek is under way.
local function draw_seek_chip(out)
    if not seek_flash or now() >= seek_flash.expires then return end
    local cw, ch = 158 * L.s, 46 * L.s
    -- Centred on the bar, not on the window: the time labels sit to its right.
    local bar_w = L.w - L.side * 2 - L.time_w * 2 - L.time_gap * 2
    local cx = L.side + bar_w / 2
    local cy = L.bar_cy - 54 * L.s
    roundrect(out, cx - cw / 2, cy - ch / 2, cw, ch, ch / 2, C.panel, a(0.9))
    roundrect_outline(out, cx - cw / 2, cy - ch / 2, cw, ch, ch / 2, C.accent, 1.6 * L.s)
    local tw, th = 11 * L.s, 13 * L.s
    local tx = cx - cw / 2 + 27 * L.s
    if seek_flash.dir < 0 then
        poly(out, { tx + tw / 2, cy - th / 2, tx - tw / 2, cy, tx + tw / 2, cy + th / 2 }, C.accent)
    else
        poly(out, { tx - tw / 2, cy - th / 2, tx + tw / 2, cy, tx - tw / 2, cy + th / 2 }, C.accent)
    end
    text(out, fmt_time(math.abs(seek_flash.delta)), cx + 14 * L.s, cy + 0.5,
        5, 15.5 * L.s, C.white, true)
end

local function draw_base(out)
    scrim(out)

    local t, sub = split_title(title)
    text(out, esc(trunc(t, 70)), L.side, L.top + 5 * L.s, 7, L.title, C.fg, true)
    if sub then
        text(out, esc(trunc(sub, 80)), L.side, L.top + 36.5 * L.s, 7, L.subtitle, C.subtitle)
    end

    if hdr_label then
        local bw, bh = 72 * L.s, 30 * L.s
        local bx, by = L.w - L.side - bw, L.top - 2 * L.s
        roundrect(out, bx, by, bw, bh, bh / 2, C.black, a(0.55))
        text(out, esc(hdr_label), bx + bw / 2, by + bh / 2 + 0.5, 5, 14 * L.s, C.accent, true)
    end

    if now() < volume_until then
        local vol = math.floor(volume + 0.5)
        local vw = 140 * L.s
        local vx = L.w - L.side - vw
        local vy = L.bar_cy - 52 * L.s
        text(out, "Volume " .. vol .. "%", L.w - L.side, vy, 6, 14 * L.s, C.white, true)
        roundrect(out, vx, vy + 20 * L.s, vw, 4 * L.s, 2 * L.s, C.white, a(0.35))
        roundrect(out, vx, vy + 20 * L.s,
            math.max(4 * L.s, math.floor(vw * math.min(100, math.max(0, vol)) / 100 + 0.5)),
            4 * L.s, 2 * L.s, C.accent, 0)
    end

    if notice and now() < notice.expires then
        local nw = 640 * L.s
        local nh = 42 * L.s
        local nx = (L.w - nw) / 2
        local ny = L.ctrl_y - 78 * L.s
        roundrect(out, nx, ny, nw, nh, nh / 2, C.black, a(0.66))
        text(out, esc(trunc(notice.text, 76)), L.w / 2, ny + nh / 2 + 0.5,
            5, 14 * L.s, C.white, true)
    end

    draw_progress(out)
    draw_seek_chip(out)
    draw_controls(out)
end

-- Menus -----------------------------------------------------------------------

local function build_entries(kind)
    local entries = {}
    if kind == "subs" then
        entries[1] = { label = "Off", value = "no" }
        for _, tr in ipairs(tracks) do
            if tr.type == "sub" then
                entries[#entries + 1] = { label = track_desc(tr), value = tr.id }
            end
        end
        if can_download then
            entries[#entries + 1] = { label = "Search online…", value = "__search__" }
        end
    elseif kind == "audio" then
        for _, tr in ipairs(tracks) do
            if tr.type == "audio" then
                entries[#entries + 1] = { label = track_desc(tr), value = tr.id }
            end
        end
        if #entries == 0 then
            entries[1] = { label = "No audio tracks", disabled = true }
        end
    else
        for _, value in ipairs(SPEEDS) do
            entries[#entries + 1] = {
                label = math.abs(value - 1) < 0.001 and "Normal" or string.format("%g×", value),
                value = value
            }
        end
    end
    return entries
end

local function entry_is_current(kind, entry)
    if entry.disabled or entry.value == nil then return false end
    if kind == "speed" then
        return math.abs((tonumber(entry.value) or 0) - speed) < 0.001
    end
    local cur = kind == "subs" and (sid or "no") or (aid or "no")
    return tostring(cur) == tostring(entry.value)
end

-- Online subtitle download ---------------------------------------------------
-- The Electron main process owns the Jellyfin calls. These two user-data paths
-- are the channel: the OSD writes a request, main writes a response.

local function send_online_request(kind, extra)
    if not menu or menu.kind ~= "online" then return end
    online_id = online_id + 1
    menu.request_id = online_id
    local request = { id = online_id, kind = kind }
    if extra then
        for key, value in pairs(extra) do request[key] = value end
    end
    pcall(mp.set_property_native, "user-data/jellyfin/request", request)
end

local function online_language_index(languages, code)
    for i, language in ipairs(languages or {}) do
        if language.code == code then return i end
    end
    return 1
end

local function select_online_language(code)
    if not menu or menu.kind ~= "online" or menu.phase == "downloading" then return end
    menu.language = code
    menu.lang_index = online_language_index(menu.languages, code)
    menu.phase = "loading"
    menu.results = {}
    menu.error = nil
    menu.area = "language"
    menu.index = 1
    menu.start = 1
    online_language = code
    render()
    send_online_request("search", { language = code })
end

local function move_online_language(delta)
    if not menu or menu.kind ~= "online" or menu.phase == "downloading" then return end
    local languages = menu.languages or {}
    if #languages == 0 then return end
    menu.area = "language"
    menu.lang_index = ((menu.lang_index - 1 + delta) % #languages) + 1
    render()
end

local function select_online_focus()
    if not menu or menu.kind ~= "online" or menu.phase == "downloading" then return end
    if menu.area == "language" then
        local language = (menu.languages or {})[menu.lang_index]
        if language then select_online_language(language.code) end
        return
    end
    local result = (menu.results or {})[menu.index]
    if not result or result.id == nil then return end
    menu.phase = "downloading"
    menu.error = nil
    render()
    send_online_request("download", {
        subtitleId = result.id,
        language = result.language or menu.language
    })
end

local function move_online_result(delta)
    local n = #(menu.results or {})
    if n == 0 then return end
    menu.area = "results"
    menu.index = ((menu.index - 1 + delta) % n) + 1
end

local function online_wheel(delta)
    if not menu or menu.kind ~= "online" or menu.phase == "downloading" then return end
    local n = #(menu.results or {})
    if n == 0 then return end
    local base
    if menu.area == "results" then
        base = menu.index
    elseif delta > 0 then
        base = 0
    else
        base = n + 1
    end
    menu.area = "results"
    menu.index = math.max(1, math.min(n, base + delta))
    render()
end

local function online_action(action)
    if not menu or menu.kind ~= "online" then return end
    if action == "focus" or action == "controls" then
        menu = nil
        show_controls()
        return
    end
    if menu.phase == "downloading" then return end
    if action == "accept" then
        select_online_focus()
    elseif action == "up" then
        if menu.area == "results" then
            if menu.index > 1 then
                menu.index = menu.index - 1
            else
                menu.area = "language"
                menu.lang_index = online_language_index(menu.languages, menu.language)
            end
        else
            move_online_language(-1)
        end
        render()
    elseif action == "down" then
        if menu.area == "results" then
            move_online_result(1)
        elseif #(menu.results or {}) > 0 then
            menu.area = "results"
            menu.index = 1
        else
            move_online_language(1)
        end
        render()
    elseif action == "left" then
        move_online_language(-1)
    elseif action == "right" then
        move_online_language(1)
    end
end

local function open_online_menu()
    menu = {
        kind = "online",
        phase = "loading",
        language = online_language,
        languages = online_languages,
        results = {},
        area = "language",
        index = 1,
        start = 1,
        lang_index = online_language_index(online_languages, online_language)
    }
    controls_visible = true
    set_sub_pos(SUB_POS_VISIBLE)
    cancel_hide()
    render()
    send_online_request("search", menu.language and { language = menu.language } or nil)
end

local function show_notice(text)
    notice = { text = text, expires = now() + 3 }
    render()
    mp.add_timeout(3, function()
        notice = nil
        render()
    end)
end

local function menu_layout()
    local n = #menu.entries
    local rows = math.max(1, math.min(n, 8))
    local mh = L.menu_pad * 2 + rows * L.menu_row
    local mx = L.w - L.side - L.menu_w
    local bottom = L.h - 170 * L.s
    local my = bottom - mh
    if my < L.top + 80 * L.s then my = L.top + 80 * L.s end
    return mx, my, L.menu_w, mh, rows, bottom
end

local function draw_menu(out)
    local mx, my, mw, mh, rows = menu_layout()
    local n = #menu.entries
    local start = 1
    if n > rows then
        start = math.max(1, math.min(menu.index - math.floor(rows / 2), n - rows + 1))
    end
    menu.start = start

    local radius = 18.9 * L.s
    roundrect(out, mx, my, mw, mh, radius, C.white, a(0.08))
    roundrect(out, mx + 1, my + 1, mw - 2, mh - 2, radius - 1, C.panel, a(0.96))

    for r = 0, rows - 1 do
        local i = start + r
        local e = menu.entries[i]
        if e then
            local rx = mx + L.menu_pad
            local ry = my + L.menu_pad + r * L.menu_row
            local rw, rh = mw - L.menu_pad * 2, L.menu_row
            local focused = i == menu.index and not e.disabled
            if focused then
                roundrect(out, rx, ry, rw, rh, 12 * L.s, C.accent, a(0.18))
                roundrect_outline(out, rx + 0.6, ry + 0.6, rw - 1.2, rh - 1.2,
                    11.4 * L.s, C.accent, 2.4 * L.s)
            end
            local color = C.text
            if e.disabled then
                color = C.muted
            elseif entry_is_current(menu.kind, e) then
                color = C.accent
            elseif focused then
                color = C.white
            end
            text(out, esc(trunc(e.label or "", 56)), rx + 27 * L.s, ry + rh / 2 + 0.5,
                4, 14.9 * L.s, color, focused)
        end
    end
end

local function online_language_label(code)
    if not code then return nil end
    for _, language in ipairs(menu and menu.languages or {}) do
        if language.code == code then return language.label or code end
    end
    return string.upper(code)
end

local function online_layout()
    local max_w = L.modal_max_w
    local pad_x = L.modal_pad_x
    local pad_y = L.modal_pad_y
    local inner_w = max_w - pad_x * 2
    local head_h = L.modal_title + 4 * L.s + L.modal_sub
    local head_gap = 14 * L.s
    local chips = {}
    local x, y = 0, 0
    for i, language in ipairs(menu.languages or {}) do
        local label = language.label or language.code or "?"
        local w = text_width(label, L.chip_font) + L.chip_pad * 2
        if x > 0 and x + w > inner_w then
            x = 0
            y = y + L.chip_h + L.chip_gap
        end
        chips[i] = { x = x, y = y, w = w, h = L.chip_h }
        x = x + w + L.chip_gap
    end
    local chips_h = #chips > 0 and (y + L.chip_h) or 0
    local chips_gap = #chips > 0 and 14 * L.s or 0
    local footer_h = L.modal_footer
    local footer_gap = 12 * L.s
    local fixed = pad_y * 2 + head_h + head_gap + chips_h + chips_gap + footer_gap + footer_h
    local max_list = math.max(L.result_h, L.modal_max_h - fixed)
    local n = #(menu.results or {})
    local error_h = menu.error and (L.result_meta + 8 * L.s) or 0
    local list_h
    if menu.phase == "loading" or menu.phase == "error" or n == 0 then
        list_h = math.min(max_list, 132 * L.s)
    else
        local content = n * L.result_h + math.max(0, n - 1) * L.result_gap + error_h
        list_h = math.max(L.result_h, math.min(max_list, content))
    end
    local panel_h = fixed + list_h
    if panel_h > L.modal_max_h then
        list_h = math.max(L.result_h, L.modal_max_h - fixed)
        panel_h = fixed + list_h
    end
    local panel_w = max_w
    local px = (L.w - panel_w) / 2
    local py = (L.h - panel_h) / 2
    local chips_y = py + pad_y + head_h + head_gap
    local list_y = chips_y + chips_h + chips_gap
    local foot_y = py + panel_h - pad_y - footer_h
    local rows = math.max(1, math.floor((list_h - error_h + L.result_gap) / (L.result_h + L.result_gap)))
    local max_start = math.max(1, n - rows + 1)
    local start = math.max(1, math.min(menu.start or 1, max_start))
    if menu.index < start then start = menu.index end
    if menu.index > start + rows - 1 then start = menu.index - rows + 1 end
    start = math.max(1, math.min(start, max_start))
    menu.start = start
    return {
        x = px,
        y = py,
        w = panel_w,
        h = panel_h,
        pad = pad_x,
        pad_y = pad_y,
        inner_w = inner_w,
        chips = chips,
        chips_y = chips_y,
        list_y = list_y,
        list_h = list_h,
        foot_y = foot_y,
        rows = rows,
        start = start,
        error_h = error_h
    }
end

local function draw_online_modal(out)
    local lay = online_layout()
    local px, py, pw, ph = lay.x, lay.y, lay.w, lay.h
    rect(out, 0, 0, L.w, L.h, C.black, a(0.72))
    roundrect(out, px, py, pw, ph, L.modal_radius, C.panel, a(0.98))
    roundrect_outline(out, px + 0.5 * L.s, py + 0.5 * L.s, pw - L.s, ph - L.s,
        L.modal_radius - 0.5 * L.s, C.line, 1 * L.s)

    text(out, "Download subtitles", px + lay.pad, py + lay.pad_y, 7, L.modal_title, C.fg, true)
    local item_title = split_title(title)
    text(out, esc(fit_text(item_title or "", lay.inner_w, L.modal_sub)), px + lay.pad,
        py + lay.pad_y + L.modal_title + 4 * L.s, 7, L.modal_sub, C.muted)

    local downloading = menu.phase == "downloading"
    for i, chip in ipairs(lay.chips) do
        local language = menu.languages[i]
        local x, y = px + lay.pad + chip.x, lay.chips_y + chip.y
        local focused = i == menu.lang_index and menu.area == "language" and not downloading
        local active = language.code == menu.language
        if focused then
            roundrect(out, x, y, chip.w, chip.h, chip.h / 2, C.accent, a(0.2))
            roundrect_outline(out, x, y, chip.w, chip.h, chip.h / 2, C.accent, 2.4 * L.s)
        else
            roundrect(out, x, y, chip.w, chip.h, chip.h / 2, C.white, a(0.05))
            roundrect_outline(out, x, y, chip.w, chip.h, chip.h / 2,
                active and C.accent or C.line, active and 1.4 * L.s or 1 * L.s)
        end
        local color = C.text
        if active then color = C.accent end
        if focused then color = C.white end
        if downloading then color = C.muted end
        text(out, esc(language.label or language.code), x + chip.w / 2, y + chip.h / 2 + 0.5,
            5, L.chip_font, color, focused or active)
    end

    local list_x = px + lay.pad
    local list_w = lay.inner_w
    local content_y = lay.list_y
    if menu.phase == "loading" then
        local label = online_language_label(menu.language)
        local message = label and ("Searching " .. label .. " subtitles…") or "Searching subtitles…"
        text(out, esc(message), list_x + 8 * L.s, lay.list_y + 14 * L.s,
            7, 14.5 * L.s, C.muted)
    elseif menu.phase == "error" and #(menu.results or {}) == 0 then
        local lines = wrap_text(menu.error or "Subtitle search failed",
            list_w - 16 * L.s, 14.5 * L.s, 2)
        for i, line in ipairs(lines) do
            text(out, esc(line), list_x + 8 * L.s,
                lay.list_y + 14 * L.s + (i - 1) * 19 * L.s, 7, 14.5 * L.s, C.error)
        end
    else
        if menu.error then
            text(out, esc(fit_text(menu.error, list_w - 16 * L.s, L.result_meta)),
                list_x + 8 * L.s, content_y + 4 * L.s, 7, L.result_meta, C.error)
            content_y = content_y + lay.error_h
        end
        local n = #(menu.results or {})
        if n == 0 then
            local label = online_language_label(menu.language)
            local message = label
                and ("No " .. label .. " subtitles found. Try another language, or check that a subtitle provider is installed on the server.")
                or "No subtitles found. Try another language, or check that a subtitle provider is installed on the server."
            local lines = wrap_text(message, list_w - 16 * L.s, 14 * L.s, 3)
            for i, line in ipairs(lines) do
                text(out, esc(line), list_x + 8 * L.s,
                    lay.list_y + 14 * L.s + (i - 1) * 19 * L.s, 7, 14 * L.s, C.muted)
            end
        else
            local row_w = list_w
            if n > lay.rows then
                local track_x = list_x + list_w - 5 * L.s
                roundrect(out, track_x, lay.list_y, 3 * L.s, lay.list_h, 1.5 * L.s,
                    C.white, a(0.14))
                local thumb_h = math.max(24 * L.s, lay.list_h * lay.rows / n)
                local max_start = math.max(1, n - lay.rows + 1)
                local frac = max_start > 1 and (lay.start - 1) / (max_start - 1) or 0
                roundrect(out, track_x, lay.list_y + (lay.list_h - thumb_h) * frac,
                    3 * L.s, thumb_h, 1.5 * L.s, C.accent, a(0.5))
                row_w = list_w - 10 * L.s
            end
            for r = 0, lay.rows - 1 do
                local i = lay.start + r
                local result = menu.results[i]
                if result then
                    local ry = content_y + r * (L.result_h + L.result_gap)
                    local focused = i == menu.index and menu.area == "results" and not downloading
                    if focused then
                        roundrect(out, list_x, ry, row_w, L.result_h, 11 * L.s, C.accent, a(0.18))
                        roundrect_outline(out, list_x + 0.6 * L.s, ry + 0.6 * L.s,
                            row_w - 1.2 * L.s, L.result_h - 1.2 * L.s,
                            10.4 * L.s, C.accent, 2.4 * L.s)
                    else
                        roundrect(out, list_x, ry, row_w, L.result_h, 11 * L.s, C.white, a(0.045))
                    end
                    local name_color = downloading and C.muted or C.text
                    if focused then name_color = C.white end
                    local text_w = row_w - L.result_pad_x * 2
                    local name = fit_text(result.name or "", text_w, L.result_name, true)
                    local meta = fit_text(result.meta or "", text_w, L.result_meta)
                    text(out, esc(name), list_x + L.result_pad_x, ry + L.result_pad_y,
                        7, L.result_name, name_color, true)
                    text(out, esc(meta), list_x + L.result_pad_x,
                        ry + L.result_pad_y + 22 * L.s, 7, L.result_meta, C.muted)
                end
            end
        end
    end

    local hint
    if downloading then
        hint = "Downloading and adding the subtitle…"
    elseif menu.area == "language" then
        hint = "← → Language · A Search · ↓ Results · B Close"
    else
        hint = "← → Language · ↑ ↓ Results · A Download · B Close"
    end
    text(out, esc(hint), px + lay.pad, lay.foot_y, 7, L.modal_footer,
        downloading and C.accent or C.muted)
end

local function draw_loading(out)
    rect(out, 0, 0, L.w, L.h, C.panel, 0)
    local cx, cy = L.w / 2, L.h / 2
    roundrect(out, cx - 40 * L.s, cy - 76 * L.s, 80 * L.s, 5 * L.s, 2.5 * L.s, C.accent, 0)
    local full = title ~= "" and title or "Starting…"
    local t, sub = split_title(full)
    if title ~= "" then
        text(out, esc(trunc(t, 72)), cx, cy - 8 * L.s, 5, 38 * L.s, C.white, true)
        text(out, esc(sub or "Starting…"), cx, cy + 46 * L.s, 5, 20 * L.s, C.muted)
    else
        text(out, "Starting…", cx, cy, 5, 38 * L.s, C.white, true)
    end
end

local function draw_error(out)
    rect(out, 0, 0, L.w, L.h, C.panel, 0)
    local cx, cy = L.w / 2, L.h / 2
    roundrect(out, cx - 55 * L.s, cy - 76 * L.s, 110 * L.s, 5 * L.s, 2.5 * L.s, C.warning, 0)
    text(out, "Playback failed", cx, cy - 8 * L.s, 5, 46 * L.s, C.white, true)
    text(out, "Press B to return", cx, cy + 52 * L.s, 5, 22 * L.s, C.muted)
end

render = function()
    layout()
    if state == "idle" then
        if last_osd ~= "" then
            mp.set_osd_ass(L.w, L.h, "")
            last_osd = ""
        end
        return
    end

    local out = {}
    if state == "error" then
        draw_error(out)
    elseif state == "loading" then
        draw_loading(out)
    else
        if not controls_visible and not menu then
            if last_osd ~= "" then
                mp.set_osd_ass(L.w, L.h, "")
                last_osd = ""
            end
            return
        end
        draw_base(out)
        if menu then
            if menu.kind == "online" then
                draw_online_modal(out)
            else
                draw_menu(out)
            end
        end
    end

    local data = table.concat(out, "\n")
    if data ~= last_osd then
        mp.set_osd_ass(L.w, L.h, data)
        last_osd = data
    end
end

-- Timers and visibility -------------------------------------------------------

cancel_hide = function()
    if hide_timer then
        hide_timer:kill()
        hide_timer = nil
    end
end

schedule_hide = function()
    cancel_hide()
    if state == "playing" and controls_visible and not paused and not menu then
        hide_timer = mp.add_timeout(HIDE_DELAY, function()
            hide_timer = nil
            if state == "playing" and not paused and not menu then
                controls_visible = false
                focus_bar = false
                set_sub_pos(SUB_POS_HIDDEN)
                render()
            end
        end)
    end
end

show_controls = function()
    if state ~= "playing" then return end
    controls_visible = true
    set_sub_pos(SUB_POS_VISIBLE)
    schedule_hide()
    render()
end

local function cancel_load()
    if load_timer then
        load_timer:kill()
        load_timer = nil
    end
end

local function reset_seek()
    scrub = nil
    seek_hold = nil
    seek_flash = nil
    if seek_timer then seek_timer:kill() end
end

local function clear_idle()
    cancel_hide()
    cancel_load()
    reset_seek()
    state = "idle"
    controls_visible = false
    focus_bar = false
    menu = nil
    paused = false
    time_pos = 0
    duration = nil
    hdr_label = nil
    title = ""
    set_sub_pos(SUB_POS_HIDDEN)
    mp.set_osd_ass(L.w, L.h, "")
    last_osd = ""
end

local function begin_loading()
    cancel_hide()
    cancel_load()
    reset_seek()
    state = "loading"
    controls_visible = false
    focus_bar = false
    menu = nil
    paused = false
    time_pos = 0
    duration = nil
    hdr_label = nil
    title = mp.get_property("media-title") or mp.get_property("filename") or ""
    render()
    load_timer = mp.add_timeout(LOAD_TIMEOUT, function()
        load_timer = nil
        if state == "loading" then
            state = "error"
            render()
        end
    end)
end

local function begin_playing()
    cancel_load()
    reset_seek()
    state = "playing"
    paused = mp.get_property_bool("pause", false)
    time_pos = mp.get_property_number("time-pos", 0) or 0
    duration = mp.get_property_number("duration")
    aid = mp.get_property("aid", "no")
    sid = mp.get_property("sid", "no")
    speed = mp.get_property_number("speed", 1) or 1
    tracks = mp.get_property_native("track-list") or {}
    set_hdr(mp.get_property_native("video-params"))
    title = mp.get_property("media-title") or mp.get_property("filename") or title
    controls_visible = true
    focus_bar = false
    menu = nil
    set_sub_pos(SUB_POS_VISIBLE)
    render()
    schedule_hide()
end

-- Actions ---------------------------------------------------------------------

local function stop_playback()
    cancel_hide()
    cancel_load()
    menu = nil
    pcall(mp.commandv, "stop")
end

local function toggle_pause()
    if state ~= "playing" then return end
    mp.set_property_bool("pause", not paused)
end

local function do_seek(seconds)
    if state ~= "playing" then return end
    pcall(mp.commandv, "seek", tostring(seconds), "relative")
    time_pos = mp.get_property_number("time-pos", time_pos) or time_pos
    show_controls()
end

-- Held seek and the paused scrubber -------------------------------------------

local function apply_target(target)
    target = clamp_time(target)
    if scrub then
        scrub.at = target
    else
        pcall(mp.commandv, "seek", string.format("%.3f", target), "absolute")
    end
    return target
end

local function flash_seek(hold)
    seek_flash = {
        dir = hold.dir,
        delta = hold.target - hold.base,
        target = hold.target,
        expires = now() + 2,
    }
    render()
end

local function seek_tick()
    local hold = seek_hold
    if not hold then return end
    if hold.holding then
        hold.target = apply_target(hold.anchor + hold.dir * scrub_distance(now() - hold.since))
        flash_seek(hold)
    elseif now() - hold.started >= HOLD_DELAY then
        hold.holding = true
        hold.since = now()
        hold.anchor = clamp_time(hold.target)
        -- Pause so the frames follow the target instead of playing past it.
        if not paused and not scrub then
            hold.resume = true
            mp.set_property_bool("pause", true)
        end
        flash_seek(hold)
    end
end

local function end_seek()
    local hold = seek_hold
    if not hold then return end
    seek_hold = nil
    if seek_timer then seek_timer:kill() end
    -- Land exactly where the marker was, even if the last seek was dropped.
    if hold.holding then apply_target(hold.target) end
    if hold.holding and hold.resume then mp.set_property_bool("pause", false) end
    if seek_flash then seek_flash.expires = now() + 0.7 end
    render()
end

local function begin_seek(dir)
    if state ~= "playing" then return end
    local base = clamp_time(scrub and scrub.at or (mp.get_property_number("time-pos", time_pos) or time_pos))
    local target = clamp_time(base + dir * SEEK_STEP)
    if seek_hold then end_seek() end
    seek_hold = {
        dir = dir,
        started = now(),
        holding = false,
        since = now(),
        anchor = target,
        base = base,
        target = target,
        resume = false,
    }
    apply_target(target)
    flash_seek(seek_hold)
    show_controls()
    if seek_timer then
        seek_timer:kill()
        seek_timer:resume()
    end
end

local function begin_scrub()
    if state ~= "playing" or scrub then return end
    scrub = { at = clamp_time(mp.get_property_number("time-pos", time_pos) or time_pos) }
    controls_visible = true
    focus_bar = false
    set_sub_pos(SUB_POS_VISIBLE)
    cancel_hide()
    render()
end

local function exit_scrub(focus)
    if not scrub then return end
    scrub = nil
    if focus then focus_bar = true end
    render()
end

-- A commits the marker. Landed on the current position, A plays instead, as
-- in the Web player ("A jumps, A again plays").
local function commit_scrub()
    if not scrub then return end
    local at = clamp_time(scrub.at)
    local cur = mp.get_property_number("time-pos", time_pos) or time_pos or 0
    scrub = nil
    if math.abs(at - cur) < 1 then
        focus_bar = false
        mp.set_property_bool("pause", false)
        return
    end
    pcall(mp.commandv, "seek", string.format("%.3f", at), "absolute")
    time_pos = at
    focus_bar = true
    render()
end

seek_timer = mp.add_periodic_timer(HOLD_TICK, seek_tick, true)

local function adjust_volume(delta)
    if state ~= "playing" then return end
    pcall(mp.commandv, "add", "volume", tostring(delta))
    volume = mp.get_property_number("volume", volume) or volume
    volume_until = now() + VOLUME_FLASH
    show_controls()
end

local function open_menu(kind)
    if state ~= "playing" then return end
    if seek_hold then end_seek() end
    scrub = nil
    local cur = kind == "subs" and (sid or "no") or (kind == "audio" and (aid or "no") or speed)
    menu = { kind = kind, entries = build_entries(kind), index = 1 }
    for i, e in ipairs(menu.entries) do
        if e.value ~= nil then
            if kind == "speed" and math.abs((tonumber(e.value) or 0) - speed) < 0.001 then
                menu.index = i
                break
            elseif kind ~= "speed" and tostring(e.value) == tostring(cur) then
                menu.index = i
                break
            end
        end
    end
    controls_visible = true
    set_sub_pos(SUB_POS_VISIBLE)
    if kind == "subs" or kind == "audio" or kind == "speed" then focus_to(kind) end
    cancel_hide()
    render()
end

local function menu_move(delta)
    if not menu then return end
    local n = #menu.entries
    if n == 0 then return end
    for _ = 1, n do
        menu.index = ((menu.index - 1 + delta) % n) + 1
        if not menu.entries[menu.index].disabled then break end
    end
    render()
end

local function menu_select()
    if not menu then return end
    local e = menu.entries[menu.index]
    if not e or e.disabled or e.value == nil then return end
    if e.value == "__search__" then
        open_online_menu()
        return
    end
    local kind = menu.kind
    menu = nil
    if kind == "subs" then
        sid = tostring(e.value)
        pcall(mp.set_property, "sid", sid)
    elseif kind == "audio" then
        aid = tostring(e.value)
        pcall(mp.set_property, "aid", aid)
    else
        speed = tonumber(e.value) or 1
        pcall(mp.set_property_number, "speed", speed)
    end
    show_controls()
end

local function move_focus(delta)
    focus_bar = true
    focus_index = ((focus_index - 1 + delta) % #FOCUS_ORDER) + 1
end

local function activate_bar()
    local id = focus_id()
    if id == "back" then
        stop_playback()
    elseif id == "play" then
        toggle_pause()
    elseif id == "subs" then
        open_menu("subs")
    elseif id == "audio" then
        open_menu("audio")
    elseif id == "speed" then
        open_menu("speed")
    end
end

local function virtual_mouse()
    local pos = mp.get_property_native("mouse-pos")
    if not pos then return nil end
    local dim = mp.get_property_native("osd-dimensions")
    local dw = dim and dim.w or mp.get_property_number("osd-width")
    local dh = dim and dim.h or mp.get_property_number("osd-height")
    if not dw or not dh or dw <= 0 or dh <= 0 then return nil end
    return pos.x * L.w / dw, pos.y * L.h / dh
end

local function click_menu(x, y)
    local mx, my, mw, mh, rows = menu_layout()
    if x < mx or x > mx + mw or y < my or y > my + mh then return false end
    local start = menu.start or 1
    for r = 0, rows - 1 do
        local i = start + r
        if menu.entries[i] then
            local ry = my + L.menu_pad + r * L.menu_row
            if y >= ry and y <= ry + L.menu_row then
                if not menu.entries[i].disabled then
                    menu.index = i
                    menu_select()
                end
                return true
            end
        end
    end
    return true
end

local function click_online_menu(x, y)
    local lay = online_layout()
    for i, chip in ipairs(lay.chips) do
        local cx, cy = lay.x + lay.pad + chip.x, lay.chips_y + chip.y
        if x >= cx and x <= cx + chip.w and y >= cy and y <= cy + chip.h then
            if menu.phase ~= "downloading" then
                menu.area = "language"
                menu.lang_index = i
                select_online_language(menu.languages[i].code)
            end
            return true
        end
    end
    local content_y = lay.list_y + (menu.error and lay.error_h or 0)
    local n = #(menu.results or {})
    local row_w = lay.inner_w - (n > lay.rows and 10 * L.s or 0)
    for r = 0, lay.rows - 1 do
        local result = menu.results[lay.start + r]
        if result then
            local ry = content_y + r * (L.result_h + L.result_gap)
            if y >= ry and y <= ry + L.result_h then
                if x >= lay.x + lay.pad and x <= lay.x + lay.pad + row_w
                    and menu.phase ~= "downloading" then
                    menu.area = "results"
                    menu.index = lay.start + r
                    select_online_focus()
                end
                return true
            end
        end
    end
    return true
end

local function on_click()
    if state ~= "playing" then return end
    if scrub then exit_scrub(false) end
    local was_visible = controls_visible
    local x, y = virtual_mouse()
    if menu and menu.kind == "online" then
        if x then click_online_menu(x, y) end
        return
    end
    if menu and x and click_menu(x, y) then return end
    if was_visible and x then
        for _, b in ipairs(control_rects()) do
            if x >= b.x and x <= b.x + b.w and y >= b.y and y <= b.y + b.h then
                focus_to(b.id)
                activate_bar()
                return
            end
        end
    end
    toggle_pause()
    show_controls()
end

local function hide_controls()
    cancel_hide()
    controls_visible = false
    focus_bar = false
    menu = nil
    set_sub_pos(SUB_POS_HIDDEN)
    render()
end

local function dispatch(action)
    if action == "click" then
        on_click()
        return
    end

    if state == "idle" then return end

    if state == "error" then
        if action == "back" then
            stop_playback()
            clear_idle()
        end
        return
    end

    if state == "loading" then
        if action == "back" then
            stop_playback()
            clear_idle()
        end
        return
    end

    if action == "wheel_up" or action == "wheel_down" then
        if menu and menu.kind == "online" then
            online_wheel(action == "wheel_down" and 1 or -1)
        end
        return
    end

    -- Same staging as the Web player: back closes a menu, then leaves the
    -- scrubber, then dismisses the visible controls, and only then stops.
    if action == "back" then
        if menu then
            menu = nil
            show_controls()
        elseif scrub then
            exit_scrub(true)
        elseif controls_visible then
            hide_controls()
        else
            stop_playback()
        end
        return
    end

    if menu then
        if menu.kind == "online" then
            online_action(action)
        elseif action == "up" or action == "left" then
            menu_move(-1)
        elseif action == "down" or action == "right" then
            menu_move(1)
        elseif action == "accept" then
            menu_select()
        elseif action == "subs" then
            open_menu("subs")
        elseif action == "audio" then
            open_menu("audio")
        end
        return
    end

    if action == "controls" or action == "focus" then
        if scrub then exit_scrub(false) end
        focus_bar = true
        controls_visible = not controls_visible or action == "focus"
        if controls_visible then
            set_sub_pos(SUB_POS_VISIBLE)
            schedule_hide()
        else
            focus_bar = false
        end
        render()
        return
    end

    if action == "up" or action == "down" then
        if scrub then
            if action == "down" then exit_scrub(true) end
            return
        end
        if action == "up" and paused then
            begin_scrub()
            return
        end
        if not controls_visible then
            controls_visible = true
            set_sub_pos(SUB_POS_VISIBLE)
            focus_bar = true
        else
            focus_bar = not focus_bar
        end
        schedule_hide()
        render()
        return
    end

    if action == "left" or action == "right" then
        local dir = action == "left" and -1 or 1
        if focus_bar and not scrub then
            show_controls()
            move_focus(dir)
            render()
        else
            begin_seek(dir)
        end
        return
    end

    show_controls()

    if action == "accept" then
        if scrub then
            commit_scrub()
        elseif focus_bar then
            activate_bar()
        else
            toggle_pause()
        end
    elseif action == "seek_back" then
        do_seek(-SEEK_JUMP)
    elseif action == "seek_fwd" then
        do_seek(SEEK_JUMP)
    elseif action == "vol_down" then
        adjust_volume(-2)
    elseif action == "vol_up" then
        adjust_volume(2)
    elseif action == "subs" then
        open_menu("subs")
    elseif action == "audio" then
        open_menu("audio")
    end
end

-- Events and properties -------------------------------------------------------

mp.register_event("start-file", begin_loading)
mp.register_event("file-loaded", begin_playing)

mp.register_event("end-file", function(e)
    cancel_hide()
    cancel_load()
    if e.reason == "error" then
        state = "error"
        controls_visible = false
        menu = nil
        render()
    else
        clear_idle()
    end
end)

mp.observe_property("idle-active", "bool", function(_, idle)
    -- An error screen must survive the idle state that follows a failed load.
    if idle and state ~= "error" then clear_idle() end
end)

mp.observe_property("osd-dimensions", "native", function()
    if state == "playing" or state == "loading" or state == "error" then render() end
end)

mp.observe_property("pause", "bool", function(_, value)
    paused = not not value
    if state ~= "playing" then return end
    if paused then
        controls_visible = true
        set_sub_pos(SUB_POS_VISIBLE)
        cancel_hide()
        render()
    else
        schedule_hide()
        if controls_visible then render() end
    end
end)

-- Deliberately no redraw here: progress is repainted by the 0.5s timer only
-- while the controls are visible, which keeps OSD churn low.
mp.observe_property("time-pos", "number", function(_, value)
    if type(value) == "number" and value == value then time_pos = value end
end)

mp.observe_property("duration", "number", function(_, value)
    duration = value
    if controls_visible then render() end
end)

mp.observe_property("aid", "string", function(_, value)
    aid = value or "no"
    if controls_visible or menu then render() end
end)

mp.observe_property("sid", "string", function(_, value)
    sid = value or "no"
    if controls_visible or menu then render() end
end)

mp.observe_property("speed", "number", function(_, value)
    speed = value or 1
    if controls_visible or menu then render() end
end)

mp.observe_property("track-list", "native", function(_, value)
    tracks = value or {}
    if menu and menu.kind ~= "online" then
        local selected = menu.entries[menu.index]
        local selected_value = selected and selected.value
        menu.entries = build_entries(menu.kind)
        menu.index = 1
        if selected_value ~= nil then
            for i, e in ipairs(menu.entries) do
                if e.value ~= nil and tostring(e.value) == tostring(selected_value) then
                    menu.index = i
                    break
                end
            end
        end
    end
    if controls_visible or menu then render() end
end)

-- Make sure the shared leaves exist before observing them; older mpv builds
-- only notify observers once a user-data sub-path has been written.
pcall(mp.set_property, "user-data/jellyfin/request", "")
pcall(mp.set_property, "user-data/jellyfin/response", "")
pcall(mp.set_property, "user-data/jellyfin/subtitle-labels", "")
pcall(mp.set_property_native, "user-data/jellyfin/capability", { canDownload = false })

mp.observe_property("user-data/jellyfin/capability", "string", function(_, value)
    if type(value) ~= "string" then return end
    local data = parse_user_data(value)
    if not data then return end
    can_download = data.canDownload == true
    if menu and menu.kind == "subs" then
        menu.entries = build_entries("subs")
        menu.index = math.max(1, math.min(menu.index, #menu.entries))
        render()
    end
end)

mp.observe_property("user-data/jellyfin/response", "string", function(_, value)
    if type(value) ~= "string" then return end
    local data = parse_user_data(value)
    if not data then return end
    if data.kind == "downloaded" then
        if menu and menu.kind == "online" then menu = nil end
        show_controls()
        show_notice("Subtitles added: " .. tostring(data.label or ""))
        return
    end
    if not menu or menu.kind ~= "online" then return end
    if data.id ~= menu.request_id then return end
    if data.kind == "results" then
        menu.language = data.language or menu.language
        menu.languages = data.languages or menu.languages
        online_language = menu.language
        online_languages = menu.languages
        menu.results = data.results or {}
        menu.phase = "results"
        menu.error = nil
        menu.area = #menu.results > 0 and "results" or "language"
        menu.index = 1
        menu.start = 1
        menu.lang_index = online_language_index(menu.languages, menu.language)
        render()
    elseif data.kind == "error" then
        local was_downloading = menu.phase == "downloading"
        menu.error = data.message or "Subtitle search failed"
        menu.language = data.language or menu.language
        menu.languages = data.languages or menu.languages
        online_language = menu.language
        online_languages = menu.languages
        menu.lang_index = online_language_index(menu.languages, menu.language)
        if was_downloading and #(menu.results or {}) > 0 then
            menu.phase = "results"
            menu.area = "results"
            if menu.index > #menu.results then menu.index = 1 end
        else
            menu.phase = "error"
            menu.area = "language"
            menu.results = {}
            menu.index = 1
            menu.start = 1
        end
        render()
    end
end)

mp.observe_property("user-data/jellyfin/subtitle-labels", "string", function(_, value)
    local data = value
    if type(value) == "string" then data = parse_user_data(value) end
    if type(data) ~= "table" then return end
    local labels = {}
    for _, entry in ipairs(data) do
        if type(entry) == "table" and entry.id ~= nil and entry.label ~= nil then
            labels[tostring(entry.id)] = tostring(entry.label)
        end
    end
    subtitle_labels = labels
    if menu and menu.kind == "subs" then
        local selected = menu.entries[menu.index]
        local selected_value = selected and selected.value
        menu.entries = build_entries("subs")
        menu.index = 1
        if selected_value ~= nil then
            for i, e in ipairs(menu.entries) do
                if e.value ~= nil and tostring(e.value) == tostring(selected_value) then
                    menu.index = i
                    break
                end
            end
        end
        render()
    end
end)

mp.observe_property("video-params", "native", function(_, value)
    set_hdr(value)
    if controls_visible then render() end
end)

mp.observe_property("volume", "number", function(_, value)
    volume = value or volume
    if controls_visible then render() end
end)

mp.observe_property("media-title", "string", function(_, value)
    if value and value ~= "" and (state == "loading" or state == "playing") then
        title = value
        render()
    end
end)

-- Moving the mouse reveals the chrome, as in the Web player.
mp.observe_property("mouse-pos", "native", function(_, pos)
    if state ~= "playing" or not pos then return end
    if pos.x == last_mouse_x and pos.y == last_mouse_y then return end
    last_mouse_x, last_mouse_y = pos.x, pos.y
    if not controls_visible then
        controls_visible = true
        set_sub_pos(SUB_POS_VISIBLE)
        render()
    end
    schedule_hide()
end)

-- Progress refresh: only while visible, and the ASS string is deduplicated.
mp.add_periodic_timer(0.5, function()
    if state == "playing" and controls_visible then render() end
end)

-- Input -----------------------------------------------------------------------

local bind_id = 0
local function bind(key, action)
    bind_id = bind_id + 1
    -- Forced: the app runs with --no-input-default-bindings, which makes the
    -- whole default section (and plain script bindings) inert. Forced bindings
    -- also win over any builtin binding left enabled on other builds.
    local ok = pcall(mp.add_forced_key_binding, key, "jellyfin-" .. bind_id, function()
        dispatch(action)
    end)
    if not ok then
        pcall(mp.add_key_binding, key, "jellyfin-" .. bind_id, function()
            dispatch(action)
        end)
    end
end

local keymap = {
    { "SPACE", "accept" }, { "ENTER", "accept" }, { "KP_ENTER", "accept" },
    { "UP", "up" }, { "DOWN", "down" },
    { "ESC", "back" }, { "BS", "back" },
    { "m", "focus" }, { "s", "subs" }, { "a", "audio" }, { "b", "back" },
    { ",", "seek_back" }, { ".", "seek_fwd" },
    { "[", "seek_back" }, { "]", "seek_fwd" },
    { "-", "vol_down" }, { "=", "vol_up" },
    { "MBTN_LEFT", "click" },
    { "WHEEL_UP", "wheel_up" },
    { "WHEEL_DOWN", "wheel_down" },
    { "GAMEPAD_ACTION_DOWN", "accept" },
    { "GAMEPAD_ACTION_RIGHT", "back" },
    { "GAMEPAD_DPAD_UP", "up" },
    { "GAMEPAD_DPAD_DOWN", "down" },
    { "GAMEPAD_LEFT_SHOULDER", "seek_back" },
    { "GAMEPAD_RIGHT_SHOULDER", "seek_fwd" },
    { "GAMEPAD_LEFT_TRIGGER", "seek_back" },
    { "GAMEPAD_RIGHT_TRIGGER", "seek_fwd" },
    { "GAMEPAD_START", "focus" },
    { "GAMEPAD_BACK", "back" },
}

for _, item in ipairs(keymap) do bind(item[1], item[2]) end

-- Left/right needs key up to know when a held scrub ends, so it uses a
-- complex binding. mpv 0.36+ has them; older builds fall back to a tap.
local seek_bind_id = 0
local function bind_seek(key, dir)
    seek_bind_id = seek_bind_id + 1
    local name = "jellyfin-seek-" .. seek_bind_id
    local action = dir < 0 and "left" or "right"
    local function tap()
        dispatch(action)
        if seek_hold then end_seek() end
    end
    local function handler(event)
        if type(event) ~= "table" then
            tap()
            return
        end
        if event.event == "down" or event.event == "press" then dispatch(action) end
        if event.event == "up" or event.event == "press" or event.canceled then
            if seek_hold then end_seek() end
        end
    end
    local ok = pcall(mp.add_forced_key_binding, key, name, handler, { complex = true })
    if not ok then
        pcall(mp.add_forced_key_binding, key, name, tap)
    end
end

for _, key in ipairs({ "LEFT", "GAMEPAD_DPAD_LEFT" }) do bind_seek(key, -1) end
for _, key in ipairs({ "RIGHT", "GAMEPAD_DPAD_RIGHT" }) do bind_seek(key, 1) end

-- Startup ---------------------------------------------------------------------

layout()

if mp.get_property("path") and mp.get_property("path") ~= "" then
    if mp.get_property_number("duration") then
        begin_playing()
    else
        begin_loading()
    end
else
    clear_idle()
end
