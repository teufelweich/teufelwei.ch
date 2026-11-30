"""Build an editable glasses model and render the opening pose in Blender."""
import math
from pathlib import Path

import bpy
from mathutils import Vector

OUTPUT = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)

scene = bpy.context.scene
bpy.context.preferences.filepaths.save_version = 0
scene.render.engine = "CYCLES"
scene.cycles.samples = 72
scene.cycles.use_denoising = False
scene.render.resolution_x = 1280
scene.render.resolution_y = 800
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX"
scene.view_settings.exposure = .40

def material(name, color, roughness=.32, metallic=0):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*color, 1)
    result.use_nodes = True
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return result

acetate = material("Warm tortoiseshell acetate", (.19, .082, .032), .23)
nodes = acetate.node_tree.nodes
links = acetate.node_tree.links
coords = nodes.new("ShaderNodeTexCoord")
noise = nodes.new("ShaderNodeTexNoise")
noise.inputs["Scale"].default_value = 3.7
noise.inputs["Detail"].default_value = 2.2
noise.inputs["Roughness"].default_value = .6
noise.inputs["Distortion"].default_value = .85
links.new(coords.outputs["Object"], noise.inputs["Vector"])
ramp = nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.interpolation = "EASE"
ramp.color_ramp.elements[0].position = .31
ramp.color_ramp.elements[0].color = (.029, .01, .006, 1)
ramp.color_ramp.elements[1].position = .71
ramp.color_ramp.elements[1].color = (.33, .147, .046, 1)
ramp.color_ramp.elements.new(.53).color = (.135, .051, .022, 1)
links.new(noise.outputs["Fac"], ramp.inputs[0])
shader = nodes.get("Principled BSDF")
links.new(ramp.outputs["Color"], shader.inputs["Base Color"])
shader.inputs["Coat Weight"].default_value = .35
shader.inputs["Coat Roughness"].default_value = .19

glass = material("Clear optical glass", (.98, .99, 1), .025)
shader = glass.node_tree.nodes.get("Principled BSDF")
shader.inputs["Transmission Weight"].default_value = 1
shader.inputs["IOR"].default_value = 1.46
metal = material("Nickel rivets", (.77, .76, .72), .26, .85)

root = bpy.data.objects.new("Glasses — animate this rig", None)
scene.collection.objects.link(root)
root.empty_display_size = .32

def mesh(name, vertices, faces, finish, parent=root):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.parent = parent
    obj.data.materials.append(finish)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj

def sweep(name, points, finish, depth, closed=False):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 24
    curve.bevel_depth = depth
    curve.bevel_resolution = 5
    curve.use_fill_caps = True
    path = curve.splines.new("BEZIER")
    path.bezier_points.add(len(points) - 1)
    for control, (position, radius) in zip(path.bezier_points, points):
        control.co = position
        control.radius = radius
        control.handle_left_type = control.handle_right_type = "AUTO"
    path.use_cyclic_u = closed
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    obj.parent = root
    obj.data.materials.append(finish)
    return obj

SECTIONS = 96

def lens_point(theta, side):
    across, up = math.cos(theta), math.sin(theta)
    # The lower half tapers and the brow flattens toward the outside hinge.
    x = .823 + .662 * across * (1 + .105 * up) * (1 + .12 * up ** 2)
    z = .578 * up + .056 * across + .022 * math.cos(2 * theta)
    y = .045 + .08 * (x - .23) ** 2
    return Vector((side * x, y, z))

def rim(side, label):
    vertices = []
    profile_sections = 12
    for index in range(SECTIONS):
        angle = index * math.tau / SECTIONS
        point = lens_point(angle, side)
        tangent = lens_point(angle + .001, side) - lens_point(angle - .001, side)
        outward = Vector((side * tangent.z, 0, -side * tangent.x)).normalized()
        thickness = .040 + .020 * max(0, math.cos(angle - .28)) ** 6 + .009 * max(0, math.sin(angle))
        for step in range(profile_sections):
            profile = step * math.tau / profile_sections
            offset = outward * (math.cos(profile) * thickness)
            offset.y += .057 * math.sin(profile)
            vertices.append(point + offset)
    faces = []
    for index in range(SECTIONS):
        for step in range(profile_sections):
            here = index * profile_sections
            following = ((index + 1) % SECTIONS) * profile_sections
            next_step = (step + 1) % profile_sections
            face = (here + step, following + step, following + next_step, here + next_step)
            faces.append(face[::-1] if side > 0 else face)
    return mesh(label + " acetate rim", vertices, faces, acetate)

def lens(side, label):
    vertices = []
    radii = (1, .99, .95, .83, .68, .48, .26, .09)
    surface = [(radius, -.029 * (1 - radius ** 2)) for radius in radii]
    rings = [(radius, depth - .008) for radius, depth in surface]
    rings += [(radius, depth + .008) for radius, depth in reversed(surface)]
    front_center = len(surface) - 1
    for radius, depth in rings:
        for index in range(SECTIONS):
            point = lens_point(index * math.tau / SECTIONS, side)
            vertices.append((side * .823 + (point.x - side * .823) * radius,
                             .077 + (point.y - .077) * radius + depth, point.z * radius))
    faces = []
    for ring in range(len(rings)):
        start, following = ring * SECTIONS, ((ring + 1) % len(rings)) * SECTIONS
        if ring == front_center:
            continue
        for index in range(SECTIONS):
            nxt = (index + 1) % SECTIONS
            faces.append((start + index, start + nxt, following + nxt, following + index))
    front_cap = range(front_center * SECTIONS, (front_center + 1) * SECTIONS)
    back_cap = range((front_center + 1) * SECTIONS, (front_center + 2) * SECTIONS)
    faces.append(tuple(front_cap))
    faces.append(tuple(reversed(back_cap)))
    if side < 0:
        faces = [face[::-1] for face in faces]
    return mesh(label + " lens", vertices, faces, glass)

for side, label in [(-1, "Left"), (1, "Right")]:
    rim(side, label)
    lens(side, label)
    sweep(label + " endpiece", [
        ((side * 1.388, .137, .346), .58),
        ((side * 1.510, .163, .303), 1.06),
        ((side * 1.600, .223, .266), .96),
        ((side * 1.628, .348, .254), .69),
    ], acetate, .083)
    sweep(label + " temple", [
        ((side * 1.622, .307, .255), 1.16),
        ((side * 1.665, .69, .254), .88),
        ((side * 1.676, 1.12, .243), .67),
        ((side * 1.653, 1.65, .215), .62),
        ((side * 1.617, 2.16, .180), .72),
        ((side * 1.577, 2.39, .028), .76),
        ((side * 1.539, 2.60, -.181), .73),
        ((side * 1.513, 2.69, -.263), .62),
    ], acetate, .060)
    for x, y, z in [(1.493, .083, .304), (1.555, .097, .284)]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=.024,
                                             location=(side * x, y, z))
        rivet = bpy.context.object
        rivet.name = label + " nickel rivet"
        rivet.parent = root
        rivet.scale = (1, .42, 1)
        rivet.data.materials.append(metal)
        for polygon in rivet.data.polygons:
            polygon.use_smooth = True

sweep("Arched saddle bridge", [
    ((-.215, .056, .195), .9),
    ((-.121, .035, .235), 1.06),
    ((0, .030, .237), .88),
    ((.121, .035, .235), 1.06),
    ((.215, .056, .195), .9),
], acetate, .067)

world = bpy.data.worlds.new("Studio ambient and seamless background")
world.use_nodes = True
world_tree = world.node_tree
ambient = world_tree.nodes.get("Background")
ambient.inputs["Color"].default_value = (.78, .85, 1, 1)
ambient.inputs["Strength"].default_value = .33
backdrop = world_tree.nodes.new("ShaderNodeBackground")
backdrop.inputs["Color"].default_value = (.72, .67, .59, 1)
camera_ray = world_tree.nodes.new("ShaderNodeLightPath")
world_mix = world_tree.nodes.new("ShaderNodeMixShader")
direct_view = world_tree.nodes.new("ShaderNodeMath")
direct_view.operation = "MAXIMUM"
world_tree.links.new(camera_ray.outputs["Is Camera Ray"], direct_view.inputs[0])
world_tree.links.new(camera_ray.outputs["Is Transmission Ray"], direct_view.inputs[1])
world_tree.links.new(direct_view.outputs[0], world_mix.inputs[0])
world_tree.links.new(ambient.outputs[0], world_mix.inputs[1])
world_tree.links.new(backdrop.outputs[0], world_mix.inputs[2])
world_tree.links.new(world_mix.outputs[0], world_tree.nodes.get("World Output").inputs[0])
scene.world = world

def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()

def panel(name, position, target, power, color, size, width):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = power
    data.color = color
    data.shape = "RECTANGLE"
    data.size = size
    data.size_y = width
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = position
    aim(obj, target)

panel("Large softbox", (-3, -4, 5), (0, 0, 0), 540, (1, .91, .79), 5, 2.8)
panel("Overhead strip", (1, 2, 5), (0, .7, 0), 610, (1, .96, .88), 4, 1.2)
panel("Front fill", (3, -4, 1.4), (0, .3, 0), 180, (.82, .9, 1), 3, 2)

camera_data = bpy.data.cameras.new("Opening camera")
camera = bpy.data.objects.new("Opening camera", camera_data)
scene.collection.objects.link(camera)
camera.location = (2.8, -7.4, 2.85)
camera_data.lens = 62
aim(camera, (.06, .72, -.025))
scene.camera = camera

bpy.context.view_layer.objects.active = root
bpy.ops.object.select_all(action="DESELECT")
root.select_set(True)

# The last part of the shot is a binocular composite. Its two viewport masks
# converge independently of the physical frame, which stays rigid.
overlay = bpy.data.materials.new("Binocular view — 70 percent focus")
overlay.use_nodes = True
tree = overlay.node_tree
tree.nodes.clear()

def connect(value, socket):
    if isinstance(value, bpy.types.NodeSocket):
        tree.links.new(value, socket)
    else:
        socket.default_value = value

def math_node(operation, first, second=0, third=0):
    node = tree.nodes.new("ShaderNodeMath")
    node.operation = operation
    for value, socket in zip((first, second, third), node.inputs):
        connect(value, socket)
    return node.outputs[0]

def ease(start, end, value):
    fraction = max(0, min(1, (value - start) / (end - start)))
    return fraction ** 2 * (3 - 2 * fraction)

def control(label):
    node = tree.nodes.new("ShaderNodeValue")
    node.label = label
    return node.outputs[0]

def color_mix(factor, one, two):
    node = tree.nodes.new("ShaderNodeMixRGB")
    for value, socket in zip((factor, one, two), node.inputs):
        connect(value, socket)
    return node.outputs[0]

def square(value):
    return math_node("MULTIPLY", value, value)

def ellipse(x, y, cx, cy, rx, ry):
    horizontal = math_node("DIVIDE", math_node("SUBTRACT", x, cx), rx)
    vertical = math_node("DIVIDE", math_node("SUBTRACT", y, cy), ry)
    return math_node("ADD", square(horizontal), square(vertical))

def soften(distance, lower, upper):
    node = tree.nodes.new("ShaderNodeMapRange")
    node.interpolation_type = "SMOOTHSTEP"
    for value, socket in zip((distance, lower, upper, 1, 0), node.inputs):
        connect(value, socket)
    return node.outputs[0]

def field(x, y, softness):
    color = (.86, .80, .71, 1)
    for cx, cy, rx, ry, shade in [
        (.20, .69, .10, .14, (.73, .21, .085, 1)),
        (.43, .61, .13, .16, (.29, .18, .44, 1)),
        (.68, .72, .09, .09, (.77, .51, .09, 1)),
        (.78, .51, .15, .15, (.20, .37, .25, 1)),
        (.27, .34, .12, .13, (.77, .51, .09, 1)),
        (.53, .31, .12, .10, (.73, .21, .085, 1)),
        (.78, .22, .08, .09, (.29, .18, .44, 1)),
        (.13, .48, .045, .07, (.20, .37, .25, 1)),
    ]:
        blob = ellipse(x, y, cx, cy, rx, ry)
        color = color_mix(soften(blob, 1 - softness, 1 + softness), color, shade)
    return color

geometry = tree.nodes.new("ShaderNodeTexCoord")
coords = tree.nodes.new("ShaderNodeSeparateXYZ")
connect(geometry.outputs["UV"], coords.inputs[0])
x, y = coords.outputs[:2]
gap = control("Half the horizontal distance between the lens centers")
radius_x = control("Lens horizontal radius")
radius_y = control("Lens vertical radius")
focus = control("Undistorted above 70%")
opacity = control("Blend from the physical camera into the lenses")
left_center = math_node("SUBTRACT", .5, gap)
right_center = math_node("ADD", .5, gap)
left = soften(ellipse(x, y, left_center, .5, radius_x, radius_y), .965, 1)
right = soften(ellipse(x, y, right_center, .5, radius_x, radius_y), .965, 1)
views = []
for direction in [-1, 1]:
    shear = math_node("MULTIPLY", math_node("SUBTRACT", y, .5), direction * .23)
    warped_x = math_node("ADD", x, math_node("ADD", shear, direction * .047))
    bowed = math_node("MULTIPLY", square(math_node("SUBTRACT", x, .5)), direction * .56)
    warped_y = math_node("ADD", y, math_node("ADD", bowed, direction * .035))
    views.append(field(warped_x, warped_y, .30))

# The overlap receives an even contribution from each lens.
total = math_node("ADD", left, right)
weight = math_node("DIVIDE", right, math_node("MAXIMUM", total, .00001))
split = color_mix(weight, *views)
inside = color_mix(focus, split, field(x, y, .02))
coverage = math_node("MAXIMUM", left, right)
picture = color_mix(coverage, (.72, .67, .59, 1), inside)
emission = tree.nodes.new("ShaderNodeEmission")
connect(picture, emission.inputs["Color"])
transparent = tree.nodes.new("ShaderNodeBsdfTransparent")
mix_shader = tree.nodes.new("ShaderNodeMixShader")
connect(opacity, mix_shader.inputs[0])
connect(transparent.outputs[0], mix_shader.inputs[1])
connect(emission.outputs[0], mix_shader.inputs[2])
output = tree.nodes.new("ShaderNodeOutputMaterial")
connect(mix_shader.outputs[0], output.inputs[0])

camera_data.clip_start = .02
projection = camera_data.view_frame(scene=scene)
# Normalize the camera frustum to the plane's distance from the camera.
corners = sorted([(p.x / -p.z, p.y / -p.z) for p in projection])
xmin, xmax = corners[0][0], corners[-1][0]
ymin, ymax = min(point[1] for point in corners), max(point[1] for point in corners)
plane_distance = .12
plate = mesh("Camera-space lens composite", [
    (xmin * plane_distance, ymin * plane_distance, -plane_distance),
    (xmax * plane_distance, ymin * plane_distance, -plane_distance),
    (xmax * plane_distance, ymax * plane_distance, -plane_distance),
    (xmin * plane_distance, ymax * plane_distance, -plane_distance),
], [(0, 1, 2, 3)], overlay, camera)
uv = plate.data.uv_layers.new(name="Viewport")
for loop, coordinate in zip(uv.data, [(0, 0), (1, 0), (1, 1), (0, 1)]):
    loop.uv = coordinate
plate.visible_shadow = False
plate.visible_diffuse = False
plate.visible_glossy = False
plate.visible_transmission = False

scene.frame_start = 1
scene.frame_end = 96
scene.render.fps = 24
focus_frame = None
for frame_number in range(scene.frame_start, scene.frame_end + 1):
    progress = (frame_number - 1) / (scene.frame_end - 1)
    turn = ease(.04, .58, progress)
    approach = ease(.30, .70, progress)
    azimuth = math.atan2(2.8, 7.4) + (math.pi - math.atan2(2.8, 7.4)) * turn
    distance = 7.9 - 2.30 * approach
    elevation = 2.85 * (1 - turn) + .19 * turn + .37 * math.sin(math.pi * turn)
    camera.location = (distance * math.sin(azimuth), -distance * math.cos(azimuth), elevation)
    aim(camera, (0, .72 * (1 - turn), -.025))
    root.location.z = .17 * math.sin(math.pi * turn)
    root.rotation_euler.y = .10 * math.sin(math.pi * turn)
    for obj, properties in [(camera, ("location", "rotation_euler")), (root, ("location", "rotation_euler"))]:
        for prop in properties:
            obj.keyframe_insert(data_path=prop, frame=frame_number)

    merge = ease(.62, .95, progress)
    separation = .245 * (1 - merge)
    rx, ry = .222 + .50 * merge, .305 + .53 * merge
    half_distance = min(1, separation / rx)
    overlap_fraction = 2 * (math.acos(half_distance) -
                            half_distance * math.sqrt(1 - half_distance ** 2)) / math.pi
    sharp = overlap_fraction > .70
    if sharp and focus_frame is None:
        focus_frame = frame_number
    for socket, value in [(gap, separation), (radius_x, rx), (radius_y, ry),
                          (focus, float(sharp)), (opacity, ease(.58, .69, progress))]:
        socket.default_value = value
        socket.keyframe_insert(data_path="default_value", frame=frame_number)

for action in [camera.animation_data.action, root.animation_data.action,
               tree.animation_data.action]:
    for channel in action.fcurves:
        for point in channel.keyframe_points:
            point.interpolation = "LINEAR"
focus_path = focus.path_from_id("default_value")
for channel in tree.animation_data.action.fcurves:
    if channel.data_path == focus_path:
        for point in channel.keyframe_points:
            point.interpolation = "CONSTANT"

for label, frame in [("Opening", 1), ("Wearer’s side", 56), ("Focus > 70%", focus_frame),
                     ("Full overlap", 92)]:
    scene.timeline_markers.new(label, frame=frame)

for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"

scene.frame_set(1)
scene.render.filepath = "//frames/frame-"
bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT / "glasses-animation.blend"))

# Fast proof render. Use the saved scene for final-resolution renders.
scene.render.resolution_percentage = 35
scene.cycles.samples = 12
scene.frame_step = 2
scene.render.filepath = str(OUTPUT / "preview" / "frame-")
bpy.ops.render.render(animation=True)
