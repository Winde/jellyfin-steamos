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

local C = {
    white   = "FFFFFF",
    muted   = "B3A198", -- #98A1B3
    text    = "E5DCD8", -- #D8DCE5
    title   = "F0EAE7", -- #E7EAF0
    fg      = "F8F5F3", -- #F3F5F8
    subtitle = "DED4CF", -- #CFD4DE
    accent  = "DCA400", -- #00A4DC, ASS is BGR
    warning = "20B0FF", -- #FFB020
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

local function online_entries()
    local entries = {}
    if not menu then return entries end
    local label = menu.language
        and ("Language: " .. string.upper(menu.language))
        or "Language: auto"
    for _, language in ipairs(menu.languages or {}) do
        if language.code == menu.language then
            label = "Language: " .. (language.label or language.code)
            break
        end
    end
    entries[1] = {
        label = label .. "  (change)",
        value = "__language__",
        disabled = menu.phase == "downloading"
    }
    if menu.phase == "loading" then
        entries[#entries + 1] = { label = "Searching…", disabled = true }
    elseif menu.phase == "downloading" then
        entries[#entries + 1] = { label = "Downloading…", disabled = true }
    elseif menu.phase == "error" then
        entries[#entries + 1] = { label = menu.error or "Subtitle search failed", disabled = true }
    elseif #(menu.results or {}) == 0 then
        entries[#entries + 1] = { label = "No subtitles found", disabled = true }
    else
        for _, result in ipairs(menu.results) do
            local meta = result.meta and (" · " .. result.meta) or ""
            entries[#entries + 1] = {
                label = trunc(result.name .. meta, 80),
                value = "sub:" .. tostring(result.id),
                subtitleId = result.id,
                language = result.language or menu.language
            }
        end
    end
    return entries
end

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

local function online_language_index()
    local languages = menu and menu.languages or {}
    for i, language in ipairs(languages) do
        if language.code == menu.language then return i end
    end
    return 1
end

local function cycle_online_language()
    if not menu or menu.kind ~= "online" then return end
    local languages = menu.languages or {}
    if #languages == 0 then return end
    local index = (online_language_index() % #languages) + 1
    menu.language = languages[index].code
    menu.phase = "loading"
    menu.entries = online_entries()
    menu.index = 1
    render()
    send_online_request("search", { language = menu.language })
end

local function open_online_menu()
    menu = {
        kind = "online",
        entries = {},
        index = 1,
        phase = "loading",
        language = nil,
        languages = {},
        results = {}
    }
    menu.entries = online_entries()
    controls_visible = true
    set_sub_pos(SUB_POS_VISIBLE)
    cancel_hide()
    render()
    send_online_request("search", nil)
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
        if menu then draw_menu(out) end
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
    if menu.kind == "online" then
        if e.value == "__language__" then
            cycle_online_language()
        elseif e.subtitleId then
            menu.phase = "downloading"
            menu.entries = online_entries()
            menu.index = 1
            render()
            send_online_request("download", {
                subtitleId = e.subtitleId,
                language = e.language or menu.language
            })
        end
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

local function on_click()
    if state ~= "playing" then return end
    if scrub then exit_scrub(false) end
    local was_visible = controls_visible
    local x, y = virtual_mouse()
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
        if action == "up" or action == "left" then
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
    if menu then
        if menu.kind == "online" then
            menu.entries = online_entries()
            menu.index = math.max(1, math.min(menu.index, #menu.entries))
        else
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
    end
    if controls_visible or menu then render() end
end)

-- Make sure the shared leaves exist before observing them; older mpv builds
-- only notify observers once a user-data sub-path has been written.
pcall(mp.set_property, "user-data/jellyfin/request", "")
pcall(mp.set_property, "user-data/jellyfin/response", "")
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
    if not menu or menu.kind ~= "online" then
        if data.kind == "downloaded" then
            show_controls()
            show_notice("Subtitles added: " .. tostring(data.label or ""))
        end
        return
    end
    if data.id ~= menu.request_id then return end
    if data.kind == "results" then
        menu.language = data.language or menu.language
        menu.languages = data.languages or menu.languages
        menu.results = data.results or {}
        menu.phase = "results"
        menu.entries = online_entries()
        menu.index = #menu.results > 0 and 2 or 1
        render()
    elseif data.kind == "downloaded" then
        menu = nil
        show_controls()
        show_notice("Subtitles added: " .. tostring(data.label or ""))
    elseif data.kind == "error" then
        menu.phase = "error"
        menu.error = data.message or "Subtitle search failed"
        menu.entries = online_entries()
        menu.index = 1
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
