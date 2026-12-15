# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.5] - 2026-12-15

### Highlights

- Faster local room detection, authenticated `/media/local` floorplan loading and clearer save errors. The editor now supports English. The 3D view releases unused textures, and setup avoids duplicate scenes.
- 本地户型识别提速，支持带认证加载 `/media/local` 户型图，保存失败会明确提示。编辑器支持英文，3D 视图释放闲置纹理，向导避免重复创建场景。
- Install the complete `yeelight_dashboard.zip` via HACS. 请通过 HACS 安装完整压缩包；独立 HA 的配置方式见仓库说明。

### Added
- Floorplan editor: "Detect rooms without AI" traces the walls of an uploaded plan image in the browser and offers the enclosed regions as dashed outlines; adopting them turns each one into a room on the current floor. Nothing is uploaded.
- Floorplan editor: image recognition goes through Home Assistant by default. The bundled Extended OpenAI Conversation integration (2.0.3, shipped with the image) is configured from the editor itself — provider preset, endpoint, API key and vision model are saved into a Home Assistant config entry through the new `lucore_floorplan.ai_status` and `ai_configure` services (administrators only; the key never lives in the browser).
- Floorplan editor: a new document starts with one floor, so drawing and recognition work without adding a floor first.
- Floorplan 3D: the surroundings are a choice — garden (default), residential, city, countryside, forest and lakeside each bring their own ground (ring road, hedges and street trees; blocks and glass towers; vegetable plots and patchwork fields; woodland and far hills; a beach, a pier and animated water) and their own buildings, trees, lampposts or reeds, all lit by the same time of day and weather. Pick it in the Environment panel: it applies while following Home Assistant too, it is saved with the dashboard, and whatever stands between the camera and the home sinks out of the way while you rotate.
- Floorplan 3D: the area outside the home is now a real environment — a shader sky that follows the time of day, a sun disc with glow, a moon and stars, an outdoor ground (lawn, planting soil, paving) that takes the building's shadow, distance fog matched to the horizon, and eight weather kinds with capped rain, snow and cloud particles (sunny, cloudy, overcast, drizzle, rain, heavy rain, snow, fog; HA weather states are classified into them and `clear-night` still works). The environment panel gets seven time-of-day shortcuts (dawn, morning, noon, afternoon, dusk, evening, late night) and `backdrop` now only pins the sky look. Weather animation pauses while the card is off screen or under reduced motion.
- Floorplan 3D: "Lower near walls" is an explicit toggle in the view bar, stored per browser and off by default — every wall keeps its full height and the doors and windows on it stay visible and clickable. The editor's 3D preview follows the same preference.
- Floorplan: wall thickness is configurable per document (`wallThickness`, 0.05–0.4 m, default 0.12) and the 2D plan, the 3D scene, the editor and its preview all follow it.
- Dashboard strategy editor: the layout presets (top, left, right, wide, compact) are rebuilt for the canvas grid — each is a page skeleton made of the cards that actually exist, with a miniature skeleton preview, a "restore default layout" action and a whole-page preview.
- Dashboard "Panel" profile: administrators get an "Adjust layout" entry under the canvas that opens the layout studio — drag or resize a card, or type its position and size, and the change is saved to the dashboard's `layout_overrides` right away (only cards that differ from the default grid are stored); the rebuilt view keeps the studio, the selected card and the scroll position, "Restore default layout" is a two-step confirmation, and members never see the studio.
- Floorplan card: the device popover also handles humidifiers (target humidity and mode when the entity supports them), robot vacuums (pause while cleaning, return to dock), valves (open, close and position) and sirens (turn on / off).
- Floorplan editor: the side panel keeps a visible warning while a selected door or window is off every wall (it will not show on the dashboard; drag it back to a wall to snap it on) or while saving is blocked.

- Floorplan card: an "Environment" panel next to the 3D controls — follow Home Assistant (sun and weather) or set the time of day, sun elevation and azimuth, light intensity, weather and backdrop by hand with a live preview; saved to the dashboard strategy. Saving needs an administrator — members get a preview-only panel whose changes are never written. In manual mode the time of day drives the sun along its arc, and the sun sliders switch off at night.
- Floorplan: doors, windows and furniture carry their own dimensions — door height, window height and sill height, and a piece of furniture's height above the floor and its own height. The editor shows them as fields that fall back to the catalogue default when left empty; the plan marks high windows (sill of 1.2 m or more) with a dashed frame and floor-to-ceiling windows with a heavier line.
- Floorplan card: doors, windows, curtains, lights, fans, screens and appliances that are not bound to an entity yet can still be operated on the plan (opening position, on/off, brightness) as a local preview; the state lives in the card and resets on reload.
- Floorplan: the 2D plan takes its colours from the same floor, wall, opening and furniture styles as the 3D view — floor patterns (wood, tile, stone, carpet) and wall colours appear on the plan in the dashboard and in the editor, mixed into the current theme so they stay readable in light and dark mode.
- Dashboard: a "Follow user theme" theme option (the default for all four profiles; a configuration saved by an older version with a profile's built-in theme is migrated to it) — views are generated without a fixed theme, so each user sees the light or dark theme chosen in their Home Assistant profile.
- Floorplan card: a placeable home board. Widgets — weather, scenes, lights per room, now playing, camera, energy, activity, security, calendar, and any Home Assistant card (tile, history graph, gauge, thermostat, media control, calendar, markdown) or custom card — can be dragged anywhere on the 2D plan or the 3D view, resized, limited to one view, pinned to a spot on the plan so they follow pan, zoom and camera, removed and restored to defaults. The layout lives in the dashboard config (`strategy.floorplan_widgets`, config schema 3) and is saved when you leave edit mode.
- Floorplan card: a right-click view menu — reset view, fit the whole floor, switch between plan and 3D, open the home board, open the floor plan editor.
- Floorplan: bound doors and windows can be tapped in both views and open a popover with the cover position slider; in 3D they carry a marker and swing with the entity's position.
- Dashboard cards: a dedicated empty-state card (icon, title, explanation and a call to action) replaces the bare markdown placeholder — for empty views, for sections with nothing to show, and for an overview with no devices in scope.
- Dashboard cards: the greeting on the overview hero follows the time of day, and routine cards list their types as pill-shaped chips only for types that actually exist.
- Floorplan card: a "Home board" drawer next to the plan with five tabs — weather (current conditions plus a five-day forecast), now playing (cover art, track info and transport controls), camera preview (live snapshots), energy use (power and total sensors with a today total) and recent events (the last six hours of the logbook). Everything is auto-discovered, so there is nothing to configure; a tab with nothing to show says so instead of staying blank.
- Floorplan 3D: daylight follows Home Assistant — the `sun.sun` elevation and azimuth pick morning, noon, evening or night, and the weather entity picks clear, cloudy, rainy or snowy light (sun strength, sky colour, exposure). Without those entities the view stays at a clear noon default.
- Dashboard cards read the Home Assistant registries: colour lights show an RGB-tinted state dot with brightness, colour temperature and effect; tiles carry the manufacturer and model as a subtitle; routine rows show the last activation or trigger with enable/disable, stop and install actions; relative times follow the Home Assistant language; climate subtitles name the preset and the current action.
- Floorplan editor: any Home Assistant entity can be bound to a piece of furniture, a door or a window — the old 22-domain allow-list is gone. Candidates are searched by name, entity id, area or domain name and filtered by domain, and the door and window panels gained a device section they never had.
- Floorplan card: tapping a bound device opens an inline control popover built from what the entity actually supports (power, brightness, colour temperature, colour, cover position, climate mode and target temperature, media transport and volume, lock, fan speed, camera snapshot, read-only readings) instead of Home Assistant's generic dialog; scenes, scripts and automations run on a single tap.
- Floorplan editor: the 3D preview modal orbits in the same direction as the dashboard's 3D view, and built chunk files keep stable names.
- Floorplan card: scroll/pinch zoom, drag pan and a zoom control for both the 2D plan and the 3D view; the card now fits on one screen instead of growing taller than the viewport.
- Floorplan card: tapping any bound device, opening or scene opens Home Assistant's native more-info dialog, so every controllable capability of every domain is available in place; unbound devices explain how to link them instead of navigating away.
- Floorplan card: bound entities show their live state on the plan (on/off dot, numeric readings such as temperature or cover position, scene marker, unavailable badge) and tapping a room lists everything in that area.
- Floorplan editor: in-app rename dialog, a collapsible side panel on narrow screens, and a usable right-button drag-pan.
- Floorplan editor: a searchable furniture library panel (recently used, fits-the-room, lights and all 20 groups) with icon tiles that match the plan symbol; pick a tile and click to place, or drag a tile onto the plan.
- Floorplan: doors have an open state (closed / ajar / open, closed by default) that both the plan and the 3D view follow.
- Floorplan: appearance is part of the document and editable in the editor — per-part colour and material for furniture (body, soft trim, accent, glass, plants, metal, water), floor and wall material and colour per room with "apply to every room", door and window-frame material and colour, and a per-floor ceiling height used by the full-height 3D view.
- Floorplan editor: the door's context menu can change the door type and its open state; "Colour and material…" entries scroll the side panel to the matching appearance group.

### Changed
- Floorplan 3D: fixture heights mean what the label says — a curtain track's height is the cloth (2.45 m by default, the track at its base height); floor, desk and lawn lamps are sized as whole fixtures standing on their base surface (desk lamps default to a 0.5 m bedside surface); other lights use their shade height; plants are whole-plant heights; wall-mounted pieces are offset by their base height. Older curtain tracks with a height of 0.3 m or less are treated as unset.
- Floorplan widgets: temperatures carry their unit (`-24.4°C`), and a weather entity from Home Assistant's demo integration is labelled "Demo" with a hover explanation instead of passing for the local weather; a real weather service takes precedence once one is configured.
- Floorplan 3D readability: room labels keep a minimum on-screen size, badges no longer overlap the room name, switched-off lights keep a hollow dot, and hovering a room or a bound fixture highlights it with a pointer cursor.
- Floorplan widgets: the edit palette starts collapsed into one bar, expands into the emptiest corner and the widgets move out of its way (the home board drawer counts as an obstacle too). In edit mode a whole widget can be dragged, not only its title bar; outside edit mode a drag attempt explains how to enter edit mode; the "⋯" menu flips above the widget when it would be clipped; widgets can be moved with the keyboard in edit mode.
- Dashboard cards: the devices card lists devices in use and shows a total, the air card shows "off" once, the climate card uses consistent units and stops mixing in outdoor weather, the security card warns about unlocked doors without repeating its counts, scene rows no longer say "active · last active", quick-scene names are no longer truncated, and a section title that repeats its first card's title is hidden.
- Floorplan card on phones (under 640 px): the home-board widgets are laid out below the plan as one full-width column, so the plan keeps at least 300 px and nothing covers it.
- Dashboard cards: the overview hero no longer carries "Turn off all lights" (the lights card does), the notice card ends with "Show N more" when it lists only the first issues, update entities read "Update available" instead of "on", the health metric says "unavailable" instead of "unknown", the media card no longer prints the editor's subtype chips, calendar / to-do / logbook / map / history cards take a full column width in sections views, the "Rooms" tab icon no longer matches the floor plan's, canvas cards keep a 16 px gutter from the sidebar and the viewport, the onboarding pill shows only its icon and progress on phones, and the shared section is called "More".
- Floorplan card: a popover for an object that is not bound to any device has a title (room and type), says that it is a preview and what binding would add, and makes "Link in the editor" the primary action; a light that is off shows "—" with empty brightness and colour-temperature tracks (dragging still turns it on); the lights widget's room rows are toggles with a power glyph and work from the keyboard (Enter / Space); the weather drawer lists low → range → high; long scene names wrap to two lines; the 3D view-control bar highlights the preset that matches the current angle; "Customize board" is called "Edit widgets".
- Floorplan editor: a picture is shrunk to at most 2048 px and 2 MB before floor-plan recognition; the height fields fit their labels, the "default" checkbox sits beside the value, and the hint says what ticking it does.
- Dashboard strategy editor: the layout step points to the in-page studio for dragging cards and keeps the per-card numbers for fine-tuning; the copy / import of a layout JSON is gone.

- Dashboard "Panel" profile (the hosted canvas): the default grid is a full-width hero over two half-width columns instead of one full-width card per row (1440×900: canvas 2760 px tall → 1164 px), the onboarding card floats without taking a grid slot, and the layout studio stays hidden until an administrator opens it. Below 720 px it stays one column sized by content.
- Dashboard cards: tiles, media controls and picture-entity cards are de-duplicated per entity, at most two cards of the same kind are generated, every view lines up on the same column grid, and own cards use a 14/20 px radius. Existing configs set to Yeelight Dark or Yeelight Minimal move to "Follow user theme" when they are older than schema 4.
- Floorplan card: home-board widgets never sit on top of each other — a widget that would land on another one is pushed along the screen edge, and on phones (under 640 px) the widgets flow below the plan in one full-width column instead of sitting on it. In board editing the palette offers Cancel (drop unsaved changes) and a two-step "restore the default board"; the widget menu closes on an outside tap or Esc; the +/− buttons zoom by 25% per step, and the plan says so when the whole floor is already in view.
- Floorplan card: a room's device count and its room popover include every bound entity that stands inside the room on the plan even when Home Assistant gives it no area (entities that do have an area keep their area).
- Floorplan card: the device popover shows an RGB-tinted power icon for colour lights and reads "—" for colour temperature while the light is in colour mode; a slider keeps showing the dragged value for 1.2 s before the entity's real value replaces it.
- Floorplan card: tapping a device, a door, a window or a room opens a popover right next to it (with an arrow pointing at the selection) that follows the object while you pan, zoom or orbit. It replaces the right-hand room drawer — the plan no longer shifts aside — and the bottom sheet that sat far away from the device. A room popover lists its devices; tapping a row swaps in that device's controls in place. Unlinked rooms and unbound items explain themselves in place instead of a toast at the bottom.
- Floorplan card: the device popover follows Home Assistant's own more-info layout — a power row with a real switch, the controls the entity supports, and "More settings" opening the native dialog.
- Floorplan navigation: left-drag pans the plan or orbits the 3D view. Pan the 3D view with Shift + drag, the middle button or by holding Space; the right button only opens the menu. The floor plan editor no longer pans with the right button either.
- Floorplan 3D: the default framing includes outdoor objects and furniture with a margin on every side, and zooming out always shows the complete floor.
- Floorplan 2D: a lit room gets a soft warm wash that reaches its walls plus a pool of light under each lit lamp; the selected room is outlined.
- Dashboard cards: in sections views every card sizes itself to its content (`rows: "auto"`). A fixed height is only used when the card config names a numeric `grid_options.rows`; canvas layout keeps numeric slot sizes.
- Dashboard cards: all Chinese and English copy is written for the people using the dashboard — card titles, subtitles, empty states, section names and card names no longer mention registries, scopes, entity types or implementation details, and the `· subtype` suffix is gone from generated card titles.
- Dashboard recipes: the standard profile shows one device card per room section instead of the overlapping activity/list/universal/single set, a lighting view made of two cards, an overview without an empty quick-scene card, and HA-native cards, per-type routine cards and camera extras only in the advanced profile. Native light tiles are named HA tiles instead of icon-only light cards.
- Build output uses stable chunk filenames (`chunks/<module>.js`); cache busting moved to a `?v=<content id>` parameter on bundle-internal references (see `build/stamp-bundle-version.mjs`).
- Floorplan editor: the 3D preview now orbits in the same direction and at the same sensitivity as the dashboard's 3D view.
- Floorplan editor: the furniture drop-down and the "only recommended" toggle are replaced by the library panel; with the furniture tool active, dragging on the canvas pans the view and Esc returns to the select tool.
- 3D walls are built from a wall network: collinear edges of neighbouring rooms become one wall line centred on the gap, so T-junctions and partially overlapping walls no longer produce doubled walls or cap/skirt overlaps.
- Sliding doors are two framed glass panels on separate tracks with a top track and a floor guide; `ajar` and `open` slide one panel fully aside.
- Floorplan editor: a furniture part's material drop-down names the material that is actually used when nothing is customised (for example "Default (fabric)"), instead of a bare "Default".
- Dashboard cards: no more blank bands between a card's sub-heading and its list, no more clipped content at the bottom of a card and no more stacked single-column status groups in narrow sections — the cause was a fixed row height per card type combined with HA's `fit-rows` sizing, a sub-heading and a list placed in separate grid rows, and a single container-query breakpoint.
- Dashboard cards: full-width rows no longer overflow the card's right edge (the card's shadow tree now uses `border-box` sizing).
- Dashboard cards: the overview hero no longer repeats the quick-scene actions shown by the quick-scene card; a room card lists the devices of a room even when every light in it is off; rooms without devices in scope are not listed; "Turn off all lights" is disabled when there is no light; sensors with a unit show the unit; scenes no longer read as "unknown".
- Floorplan 3D look: brighter exposure with more room-light bounce, materials that read as what they are (wood floor, warm walls, glass, brushed metal, oatmeal and charcoal fabric, brass), ceiling lights as downlights that light the floor — only the brightest lit room casts a contact shadow — and a glow that scales with brightness. Rooms that are unlit at night stay readable instead of turning into a dark brown block.
- Floorplan 3D: room names drop the grey capsule and are printed as outlined text on the floor; the text colour flips on dark floors and at night.
- Floorplan 2D: furniture is drawn with architectural plan symbols, one per catalogue type — beds with headboard, pillows and a folded corner; sofas and chairs with back, arms and cushion seams; tables with an inset top and chair groups; cabinets with door seams and handles; hobs, fridge doors, sink and drum; toilet cistern and seat, bathtub inset, shower glass; floor lamps, strips and pendants; plant leaf clusters; rugs and curtains. The dashboard plan, the editor canvas and the furniture library tiles share the same symbols, line width stays one screen pixel at any zoom, and an unknown type falls back to a rounded outline.
- Advanced profile recipes: lighting is one Lights card (on now, all lights grouped by room) next to a per-room section; routines is one "All routines" card in five zones (scenes, scripts, automations, schedules, buttons, six rows per zone) with a merged calendar and to-do lists; health is device health, security, presence and — when such devices exist — network and hosts, plus five HA cards (alarm panel, map, logbook, history, statistics). Every card type stays registered and can still be added by hand.
- Dashboard cards: "Turn off all lights" on the overview hero is a secondary button; the status card no longer repeats the hero's room list; health and host cards leave out config and diagnostic entities; statistics graphs show two series; logbooks list only entities that changed in the last 24 hours.
### Fixed
- Floorplan card: the device popover no longer covers board widgets. At tablet widths the widgets fill the bottom of the canvas, so tapping a device there put the popover on top of the scenes, lights or weather widget; it now picks a side that covers nothing, or slides to the nearest clear position (the tapped device counts too).
- Floorplan card: weather conditions follow Home Assistant's Chinese names — overcast (`cloudy`) is 阴, partly cloudy (多云), pouring (暴雨), thunderstorms (雷阵雨), windy (大风) — and hail has a translation (冰雹) instead of showing the raw state.
- Floorplan card: the environment panel labels the sky row 天空 / Sky instead of 底图 / Backdrop, which sounded like the plan image. The stored key is unchanged.
- Floorplan 3D: the followed weather no longer comes from Home Assistant's demo integration when a real weather entity exists — the scene kept raining the demo's rain after a real weather service was set up.
- Floorplan 3D: a room that sits inside another room's outline (a bedroom inside an L-shaped living room) no longer flickers between two floors while the view rotates — each floor is cut geometrically where a smaller room covers it, instead of relying on depth offsets.
- Floorplan editor: the edge-length label shown while drawing a room no longer turns into a solid wedge — its 3px text outline was read as 3 metres on the metre-based canvas; it now keeps a constant on-screen width.
- Floorplan editor, from a hands-on pass with a real mouse and keyboard: clicks on existing doors, windows, furniture or rooms no longer get swallowed while a drawing or placing tool is active (corners were lost, new items could not be placed); clicking back on the start point closes the room; Enter with fewer than three points explains itself; a door dragged past the end of its wall no longer jumps to a collinear wall; Shift+click multi-select works; Shift+scroll pans 1:1; the side panel closes on Esc as its button promises; right-clicking empty canvas opens the canvas menu; the D shortcut no longer also opens Home Assistant's global search.
- Floorplan weather widget: the temperature line wraps instead of spilling out of the card once the unit and the demo tag are shown.
- Floorplan card: a door or window bound to a lock or sensor keeps an opening slider in its popover — the lock's own switch stays, the opening is a clearly labelled on-plan preview, and the leaf moves in 2D and 3D. Bound to a cover, the reported position still wins.
- Floorplan card: the room device list shows a scene as "Last activated 5 minutes ago" instead of the raw timestamp string.
- Floorplan 2D: tapping a room no longer paints a solid black disc with a white rim around it. The room's hit polygon is keyboard-focusable and kept the browser's default focus ring; the plan is drawn in metres, so Chromium scaled that 5px ring until it covered half the plan (most visible in Microsoft Edge after zooming in). The room now draws its own keyboard focus — a dashed accent outline — instead.
- Floorplan 2D: every fill and stroke on the plan carries a literal fallback and rooms no longer carry a CSS drop-shadow filter. This is hardening for a theme whose variables fail to resolve; it is not the cause of the black ring above.
- Floorplan widgets were stacked in the top-left corner of the plan and could not be clicked or dragged — a style rewrite for narrow screens had dropped the base placement rules.
- Floorplan 3D: doors no longer disappear and reappear while the home is rotated (near-wall hysteresis survives rebuilds and a lowered wall hides only its windows), and flickering colour patches on overlapping room floors are gone (small rooms always draw above large ones).
- Lighting profile: the overview listed lights while the lighting page said there are none — the profile's default scope now includes devices managed by `lucore_gateway` and the Yeelight classifier recognises that integration (an explicitly saved scope is kept).
- Dashboard: empty-state buttons and the onboarding layer no longer point non-administrators at `/config/*` pages they cannot open, "turn off all lights" is disabled while every light is already off, the energy card no longer makes a carbon-monoxide reading its headline, and the strategy editor no longer stores an empty scene limit as 1 or shows a value it did not save. The unused "show non-Yeelight entities" checkbox is gone (the scope setting covers it).
- Floorplan card: on a phone the home-board widgets no longer cover most of the plan, and the plan row no longer collapses to zero height while the widgets are placed.
- Floorplan card: the weather drawer printed the high temperature to the left of the low one, long scene names were cut to a single clipped line, and the "Link in the editor" action of an unbound object was easy to miss.
- Floorplan editor: "Off-floor height" was truncated in the side panel, the "default" checkbox stacked under its value, and the field hint described the opposite of the actual behaviour.

- Live smoke (`npm run test:live`): the helper injected the bundle with the wrong argument, so the strategy element was never found and the check failed on every run; the strategy editor factory is awaited now that the entry defers to the main bundle, the scenes page may be an empty state, and the aggregate navigation expectations follow the current contract (switch view inside the dashboard, drill down to the native page on a second tap, fall back to the native page outside the dashboard).
- Floorplan card: the scene widget shows the scene names on its buttons again — the two-column chip grid also matched the widget shell, which squeezed every button down to its icon; on narrow screens the chips stack in one column and carry their full name as a hover title.
- Floorplan card: regular members no longer make Home Assistant log a refused event subscription when the plan loads (only administrators subscribe to the floorplan-saved event), and the card no longer stacks a second visibility listener and stale timer on every update. The home-board edit button is offered to administrators only — members could rearrange widgets that were never saved; the home-board drawer stays available to them as a view.
- Floorplan editor: the line that erases the wall under a door or window was 1 metre wide (an invalid `calc()` left the stroke at its initial value) and painted a 60-pixel band of the neighbouring room's floor across every opening; it is now exactly one wall thickness.
- Floorplan: the line that erases the wall under an opening is split in two halves that take the floor colour of the room on each side, so a custom floor no longer bleeds through a doorway or leaves a pale threshold at an outside door.
- Floorplan 3D: the floor is no longer mirrored relative to the 2D plan, and a room's floor colour no longer bleeds into the wall gaps of its neighbours (opening gaps are drawn in the wall colour at the full wall thickness).
- Floorplan card: the dashboard resource registers its elements the moment the entry script runs instead of after five statically imported chunks have finished loading, so the first opening no longer risks Home Assistant's 5-second time-out.
- Floorplan card: the 3D view-control bar gets a grid row of its own (it used to be drawn underneath the canvas), and the 3D canvas no longer covers the card footer.
- Floorplan 2D: the dark ring around lit rooms is gone (the wash now covers the whole room), and tapping an unbound piece of furniture selects the room it stands in — the kitchen could not be selected before.
- Floorplan 3D: walls facing the camera switch to low walls with hysteresis, so doors and windows no longer flicker or disappear when the camera hesitates near the threshold.
- Floorplan: area names from the registry resolve again on Home Assistant 2026.10, where the registries are keyed objects instead of arrays.
- Floorplan 3D: the glow colour of a lit lamp was assembled without the leading `#` and could not be parsed as a colour.
- Dashboard: layout overrides saved under the old per-subtype keys (`lighting.status`, `lighting.devices`, `lighting.native`, `routines.*`, `health.*_product`) move to the new keys when the config loads; unknown keys are kept.
- Floorplan card: starting a drag on a home-board widget and releasing it somewhere else no longer triggers the widget's header navigation or runs a scene — browsers also dispatch a click for such a drag, which used to take the page to another view.
- Floorplan card: an unsupported action now reports Home Assistant's own reason (for example which entity rejected which service) instead of a generic "try again"; the popover and the drawer no longer keep a stale error from the previous tab or view.
- Floorplan card: media players that expose no play or pause capability (browse, search and group players) no longer show a transport button that could only fail.
- Floorplan card: the weather forecast is read through the subscription command Home Assistant still registers, with a timeout and a fallback to the one-shot query; the previous one-shot-only path returned nothing on current Home Assistant versions.
- Floorplan card: camera snapshots authenticate with the camera entity's own long-lived token instead of the user session token, which Home Assistant rejected with 403.
- Floorplan editor: the device candidates of a door or a window are no longer shared with the same-numbered door or window on another floor, and a binding on an un-numbered door or window is no longer offered a second time.
- Floorplan editor: the "devices in this room" chips no longer include a Yeelight device that belongs to a different room, and a bound entity hidden by the current filter is still shown as selected in the drop-down.
- Floorplan editor: typing in a text field no longer triggers canvas shortcuts (tools, delete, save, reset view).
- Floorplan editor: the browser's own context menu no longer appears next to the editor's on right click.
- Floorplan editor and dashboard 3D: doors and windows now follow the document — opening type, hinge side, in/out swing, width and height — instead of one fixed shape; the geometry is derived from the same symbols the 2D plan draws.
- Furniture whose size was reset falls back to the catalogue default in the 2D plan, the editor and 3D, instead of becoming a 0.8 m square or a dot.
- Floorplan editor: narrow screens no longer get a horizontal page scrollbar while the side panel drawer is closed.
- 3D: a wall no longer covers a door opening when the neighbouring room's edge is collinear but not identical (T-junctions, partially overlapping walls); openings cut the wall with a lintel above doors and a sill wall below windows.
- 3D: light shades follow the fixture's rotation (a rotated light strip used to keep its old direction).
- Floorplan editor: ArrowUp / ArrowDown in the library move one row instead of two, and a piece placed from the library is selected right away (its side panel used to be replaced by the room's).
- 3D room labels that would overlap on screen are hidden for that view instead of printing over each other.
- 2D plan: a closed swing door still draws its swing arc, so it can be told apart from a window; the leaf lies flat in the opening and only its angle shows how far the door is open.

## [0.1.3] - 2026-06-23

### Changed

- Install Playwright Chromium in GitHub Actions before browser smoke checks so HACS validation and tag release workflows are repeatable on fresh runners.

## [0.1.2] - 2026-06-23

### Added

- Add GitHub Actions validation for HACS plugin publication and repeatable release asset uploads.
- Add HACS custom repository badges and a real dashboard screenshot to the English and Chinese README files.

### Changed

- Align `hacs.json` with frontend plugin publication by removing region restrictions and keeping a single JavaScript release asset.
- Document HACS default-store submission under the `plugin` category.

## [0.1.1] - 2026-06-23

### Changed
- Lock legacy-derived coverage to current product card subtypes, dashboard card definitions, recipes, and native recipe mapping tests.
- Update image URL editor placeholder examples so new installs no longer point at the retired `/local/yeelight/` runtime path.

### Removed
- Remove migration-only legacy inventory documentation and scanner tooling from the HACS package repository after the v0.1.0 migration was validated.

## [0.1.0] - 2026-06-22

### Added
- Home Assistant Community Dashboard Strategy registration through `window.customStrategies`.
- HA-native generated `sections` and managed `canvas` dashboard modes.
- Yeelight product dashboard cards with HA visual editor support.
- Legacy widget migration inventory and subtype-based product card mapping.
- Release validation for frontend-only HACS resource packaging, documentation, and live-smoke entry points.

### Changed
- Document first-use behavior explicitly: installation registers the frontend resource but does not auto-create a Home Assistant dashboard.
- Document the optional `ha_yeelight_themes` dependency and default theme fallback behavior.
- Product-card aggregate controls now prefer stable Home Assistant native routes such as entity registry, area dashboard, scene dashboard, lighting, security, history, media browser, and repairs.
- Product-card entity rows, titles, and body areas now open Home Assistant native more-info dialogs instead of limiting details to icon-only clicks.

### Fixed
- Strategy Editor `config-changed` events now preserve `strategy.type: custom:yeelight-dashboard`, avoiding Home Assistant's "No type provided" validation error after visual edits.
- Live resource smoke now checks the installed `/local/ha_yeelight_dashboard.js` hash against the built `dist/` bundle before validating Lovelace resource registration.

### Removed
- Removed outdated backend panel/API release notes that do not apply to this frontend-only dashboard strategy package.
