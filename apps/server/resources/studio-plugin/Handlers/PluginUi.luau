--!nocheck

local HttpService = game:GetService("HttpService")
local PluginGuiService = game:GetService("PluginGuiService")

local State = require(script.Parent.Parent.State)

local PluginUi = {}

local ownPanels = { SealCodeStudioPanel = true }
local probes = {}
local probeLifetime = 15

local function failure(code: string, message: string)
	return { success = false, errorCode = code, error = code, message = message }
end

local function panels()
	local list = {}
	for _, child in PluginGuiService:GetChildren() do
		if child:IsA("PluginGui") and not ownPanels[child.Name] then
			table.insert(list, child)
		end
	end
	return list
end

local function keysOf(list)
	local keys = {}
	local seen = {}
	for _, widget in list do
		local shared = 0
		for _, other in list do
			if other.Name == widget.Name then
				shared += 1
			end
		end
		local key = if shared > 1 and widget.Title ~= "" and widget.Title ~= widget.Name then widget.Name .. " / " .. widget.Title else widget.Name
		seen[key] = (seen[key] or 0) + 1
		keys[widget] = if seen[key] > 1 then key .. " #" .. seen[key] else key
	end
	return keys
end

function PluginUi.keyOf(widget: PluginGui): string
	return keysOf(panels())[widget] or widget.Name
end

function PluginUi.allowed(widget: PluginGui): boolean
	return (State.currentToggles().pluginPanels or {})[PluginUi.keyOf(widget)] == true
end

function PluginUi.find(spec)
	if type(spec) ~= "string" or spec == "" then
		return nil, failure("invalid_plugin_target", "Name the panel as plugin:<panel>, using a panel from inspect_ui target plugins.")
	end
	local list = panels()
	local keys = keysOf(list)
	for _, widget in list do
		if keys[widget] == spec then
			return widget, nil
		end
	end
	local matches = {}
	for _, widget in list do
		if widget.Name == spec or widget.Title == spec then
			table.insert(matches, widget)
		end
	end
	if #matches > 1 then
		local open = {}
		for _, widget in matches do
			if widget.Enabled then
				table.insert(open, widget)
			end
		end
		if #open == 1 then
			return open[1], nil
		end
	end
	if #matches == 1 then
		return matches[1], nil
	end
	local names = {}
	for _, widget in (if #matches > 1 then matches else list) do
		table.insert(names, keys[widget])
	end
	table.sort(names)
	local result = if #matches > 1
		then failure("ambiguous_plugin_panel", "Several plugin panels match " .. spec .. "; use one of these exact names.")
		else failure("plugin_panel_not_found", "No plugin panel is named " .. spec .. ".")
	result.panels = names
	return nil, result
end

local function describe(widget: PluginGui, key: string)
	local size = widget.AbsoluteSize
	return {
		panel = key,
		name = widget.Name,
		title = widget.Title,
		open = widget.Enabled,
		elements = #widget:GetDescendants(),
		size = { size.X, size.Y },
		allowed = (State.currentToggles().pluginPanels or {})[key] == true,
	}
end

function PluginUi.refuse(widget: PluginGui)
	local key = PluginUi.keyOf(widget)
	local title = if widget.Title ~= "" then widget.Title else widget.Name
	if State.panelRequests[key] == nil then
		State.panelRequests[key] = title
		State.notice = "An agent asks to use the plugin panel " .. title .. ". Allow it under Tools."
		warn("[Harp] An agent asks to click and type in the plugin panel \"" .. title .. "\". Allow it in Harp's Tools page in Studio.")
		State.changed()
	end
	local result = failure("plugin_panel_not_allowed", "The user has not allowed agents to click or type in the plugin panel " .. key .. ". Harp asked them in Studio's Harp panel (Tools page); wait for them to allow it, then retry.")
	result.panel = key
	return result
end

function PluginUi.arm(target: GuiObject, extra)
	local token = HttpService:GenerateGUID(false)
	local probe = { events = {}, connections = {}, target = target }
	local function record(name: string)
		table.insert(probe.events, name)
	end
	if target:IsA("GuiButton") then
		table.insert(probe.connections, target.MouseButton1Down:Connect(function()
			record("MouseButton1Down")
		end))
		table.insert(probe.connections, target.Activated:Connect(function()
			record("Activated")
		end))
	end
	if not target:IsA("GuiButton") and not target:IsA("TextBox") then
		table.insert(probe.connections, target.InputBegan:Connect(function(input)
			if input.UserInputType == Enum.UserInputType.MouseButton1 then
				record("InputBegan")
			end
		end))
	end
	if target:IsA("TextBox") then
		table.insert(probe.connections, target.Focused:Connect(function()
			record("Focused")
		end))
		table.insert(probe.connections, target.FocusLost:Connect(function(enter)
			record(if enter then "FocusLost(enter)" else "FocusLost")
		end))
	end
	probe.extra = extra
	probes[token] = probe
	task.delay(probeLifetime, function()
		local stale = probes[token]
		if stale then
			probes[token] = nil
			for _, connection in stale.connections do
				connection:Disconnect()
			end
		end
	end)
	return token
end

local function collect(token)
	local probe = probes[token]
	if probe == nil then
		return failure("probe_expired", "That input check expired.")
	end
	probes[token] = nil
	for _, connection in probe.connections do
		connection:Disconnect()
	end
	local result = { success = true, events = probe.events }
	if probe.target:IsA("TextBox") then
		result.text_after = probe.target.Text
	end
	return result
end

function PluginUi.query(args)
	local op = args.op or "list"
	if op == "list" then
		local list = panels()
		local keys = keysOf(list)
		local out = {}
		for _, widget in list do
			table.insert(out, describe(widget, keys[widget]))
		end
		table.sort(out, function(a, b)
			return a.panel < b.panel
		end)
		return { success = true, panels = out }
	elseif op == "describe" then
		local widget, problem = PluginUi.find(args.panel)
		if widget == nil then
			return problem
		end
		local result = describe(widget, PluginUi.keyOf(widget))
		result.success = true
		return result
	elseif op == "probe" then
		return collect(args.token)
	elseif op == "mouse" then
		local widget, problem = PluginUi.find(args.panel)
		if widget == nil then
			return problem
		end
		local position = widget:GetRelativeMousePosition()
		return { success = true, position = { position.X, position.Y } }
	end
	return failure("invalid_request", "op must be list, describe, probe or mouse.")
end

function PluginUi.setOpen(args)
	local widget, problem = PluginUi.find(args.panel)
	if widget == nil then
		return problem
	end
	local open = args.open == true
	widget.Enabled = open
	if open then
		local deadline = os.clock() + 1.5
		while #widget:GetDescendants() == 0 and os.clock() < deadline do
			task.wait(0.05)
		end
		task.wait(0.2)
	else
		task.wait(0.1)
	end
	local result = describe(widget, PluginUi.keyOf(widget))
	result.success = true
	if open and result.elements == 0 then
		result.warning = "The panel opened empty: this plugin builds its UI only from its own toolbar button. Ask the user to click that button once, then inspect again."
	end
	return result
end

return PluginUi
