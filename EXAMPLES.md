# Examples using Custom-ui

## Icon color

Custom-ui's `icon_color` takes [any valid CSS color value](https://www.w3schools.com/cssref/css_colors_legal.php), for example `#FFACAC`, `red`, `rgba(10, 20, 30, 0.5)`. The color is applied as-is and is not affected by the brightness attribute.

A static color needs no `templates`.

Simply set `icon_color: red` in [any of the customization options](https://www.home-assistant.io/integrations/homeassistant/#manual-customization) and it works.

Templates only come in when the color needs to be *dynamic*, based on state or attributes:

```yaml
homeassistant:
  customize_glob:
    sensor.*_power:
      icon_color: red
```

## Templates

Custom-ui's `templates` attribute allows you to inject your own expressions and code, using JavaScript or template literals, in order to override entity attributes.
Within the code / template literals, you have full access to the entity's state object.

Custom-ui can template any attribute, including an existing `friendly_name`. A templated `friendly_name` is displayed only where the native HA frontend reads that attribute. Where HA uses the [newer naming scheme](https://www.home-assistant.io/dashboards/naming/)—the entity-registry name via `formatEntityName()`—the custom-ui template is not used for the displayed name.

In order for a template to return "nothing", return `null` from your template. Note that `null` can only be returned using code format,
as template literal format always returns a string.

> **Note that all JavaScript templates are evaluated in your browser, unlike Jinja2 templates, which are evaluated server-side and use a different syntax.**

### Formats

You can provide the template in two different formats:

*   If the template contains the word `return` it will be treated as raw JavaScript code.
*   Otherwise it will be treated as a JavaScript template literal that returns a string.

> Source: [Original custom-ui doc on Templates](https://github.com/andrey-git/home-assistant-custom-ui/blob/master/docs/templates.md).

## Always use a guard

Not every entity is always in a state you anticipated: it can be `unknown` or `unavailable`, especially during startup. A guard covers those cases by returning a fallback value.

The guard is set as the `else` clause: in the examples below it is the last line, starting with `return`. The word `else` itself is not required, though it is valid. Remember to delimit the lines with a `;`.

## Did you know...

Several integrations in core Home Assistant allow to set additional attributes. Like [Template](https://www.home-assistant.io/integrations/template/#attributes).
Using custom-ui, the user can add an `icon_color` attribute, and set a regular Jinja template on that attribute. We can even use the `this` variable.

Example:

```
template:

  - sensor:

    - unique_id: doors
      name: Doors
      state: >
        {% set count = expand('binary_sensor.doors')
                               |selectattr('state','==','on')
                               |list|count %}
        {{count}}
      icon: >
        {{'mdi:door-open' if this.state|int(default=0) > 0 else 'mdi:door-closed'}}
      attributes:
        icon_color: >
          {{'var(--alert-color)' if this.state|int(default=0) > 0 else 'var(--primary-color)'}}
```

## Variables
### Global variables
Those variables allow one entity to set an attribute based on another entity or some other "external" thing. Using those hurts UI performance, so use them only if you indeed want an entity to depend on something external.

`hass` - the hass object

`entities` - a map object from `entity_id` to state objects.

### Local variables
`entity` - the state object for the current entity.
 Note that if you are using device or context aware attributes then the object you get is already modified.

`attributes` attributes map of the current entity. Shortcut for `entity.attributes`.

`attribute` the original (non-template) value of the attribute being calculated by a template.

`state` the original (non-template) state of the entity.

## Changes not applying?

Changes to the configuration used by custom-ui apply on the next state change of the related entity. If you have reloaded your YAML via Developer Tools > YAML > Location & Customizations and it didn't "kick in", force a state change in the entity you're testing and it will.

## Configuration examples

```yaml
##########################################################################################
# Domain
# Set and forget: applies to every entity in the domain. An individual entity
# customization overrides the domain customization, and must then be complete.
##########################################################################################

homeassistant:
  customize_domain:

    automation:
      templates: &state_color  # <-- define a yaml anchor here
        icon_color: >
          if (state === 'on') return 'gold';
          return 'steelblue';

# or use a theme variable:

      templates: &state_color
        icon_color: >
          if (state === 'on') return 'var(--primary-color)';
          return 'steelblue';

    binary_sensor:
      templates:
        <<: *state_color  # <-- and use it on any other entity in this file
  
    input_boolean:
      templates: *state_color # <-- or even shorter like this
  
    switch:
      templates:
        icon: >
          if (state === 'on') return 'mdi:toggle-switch';
          return 'mdi:toggle-switch-off';
        <<: *state_color

##########################################################################################
# Glob
# Applies to every entity matching the glob pattern, in one customization.
##########################################################################################

  customize_glob:

    person:
      templates:
        # entity pictures from the media share: custom-ui resolves media-source URIs
        # (background: TECHNICAL.md#media-source-resolution, released in 20261221)
        entity_picture: >
          var id = entity.entity_id.split('.')[1];
          var path = 'media-source://media_source/local/images/family/';
          if (state === 'not_home' || state === 'unknown') return path + id + '_not_home.png';
          return path + id + '.jpg';

    light.garden_spot_*:
      icon: mdi:spotlight-beam
    
    device_tracker.*_bt:
      templates:
        icon: >
          if (state === 'home') return 'mdi:bluetooth';
          return 'mdi:bluetooth-off';
        icon_color: >
          if (state === 'home') return 'blue';
          return 'grey';
    
    device_tracker.*laptop*:
      templates: &device_color
        icon_color: >
          if (state === 'home') return 'gold';
          return 'steelblue';
    
    device_tracker.ipad*:
      templates:
        <<: *device_color
    
    device_tracker.googlehome_*:
      templates:
        icon_color: >
          if (state === 'home') return 'rgb(0,128,0)';
          return 'rgb(255,0,0)';

# any valid Css color code is allowed.
# above 'rgb(1,2,3)' is identical to using the color names 'green' and 'red'

    input_number.*_volume:
      templates: # state is a string
        icon: >
          if (state === '0.0') return 'mdi:volume-off';
          if (state <= '0.3') return 'mdi:volume-low';
          if (state <= '0.6') return 'mdi:volume-medium';
          return 'mdi:volume-high';
        icon_color: >
          if (state === '0.0') return 'darkblue';
          if (state <= '0.1') return 'mediumblue';
          if (state <= '0.2') return 'blue';
          if (state <= '0.3') return 'dodgerblue';
          if (state <= '0.4') return 'lightblue';
          if (state <= '0.5') return 'turquoise';
          if (state <= '0.6') return 'green';
          if (state <= '0.7') return 'darkgreen';
          if (state <= '0.8') return 'orange';
          if (state <= '0.9') return 'crimson';
          return 'firebrick';
    
    sensor.*_sensor*temperature:
      templates: # state is a number
        icon_color: >
          if (state < -20) return 'black';
          if (state < -15) return 'navy';
          if (state < -10) return 'darkblue';
          if (state < -5) return 'mediumblue';
          if (state < 0) return 'blue';
          if (state < 5) return 'dodgerblue';
          if (state < 10) return 'lightblue';
          if (state < 15) return 'turquoise';
          if (state < 20) return 'green';
          if (state < 25) return 'darkgreen';
          if (state < 30) return 'orange';
          if (state < 35) return 'crimson';
          return 'firebrick';
    
    sensor.*_motion_sensor:
      templates: &battery_color
        icon_color: >
          if (state > 75) return 'green';
          if (state > 50) return 'gold';
          if (state > 25) return 'orange';
          if (state > 10) return 'brown';
          return 'red';
    
    sensor.*_dimmer:
      templates:
        <<: *battery_color
    
    sensor.*_remote_control*:
      templates:
        <<: *battery_color
    
    switch.sw_boiler_utility_room*:
      templates:
        icon: >
          if (state === 'on') return 'mdi:water-boiler';
          return 'mdi:water-boiler-off';
        <<: *state_color # remember this one? defined in the Domain above, also use here.
                         # Yaml anchors are defined per text file. Within that file you
                         # can re-use them anywhere.
                         # You can NOT use anchors from another file.
    
    switch.sw_freezer_utility_room*:
      templates:
        icon: >
          if (state === 'on') return 'mdi:fridge';
          return 'mdi:fridge-outline';
        <<: *state_color
    
    sensor.nas_exceeded_max_bad_sectors_*:
      templates:
        icon: >
          if (state === 'True') return 'mdi:alert-circle';
          return 'mdi:check-circle';
        icon_color: >
          if (state === 'True') return 'red';
          return 'green';
    
    sensor.nas_status_*:
      templates:
        icon_color: >
          if (state === 'warning') return 'red';
          return 'green';
    
    sensor.nas_below_min_remaining_life_*:
      templates:
        icon: >
          if (state == 'True') return 'mdi:alert-circle';
          return 'mdi:check-circle';
        icon_color: >
          if (state === 'True') return 'red';
          return 'green';
    
    sensor.*_motion_sensor_sensitivity:
      templates:
        icon: >
          return 'mdi:numeric-' + state + '-box-multiple-outline';
        icon_color: >
          if (state === '0') return 'grey';
          if (state === '1') return 'blue';
          if (state === '2') return 'green';
          if (state === '3') return 'orange';
          return 'red';


##########################################################################################
# Entities
# For entities that need their own customization.
##########################################################################################

  customize:
    sensor.nas_status_volume_1:
      templates:
        icon_color: >
          if (state === 'warning') return 'red';
          return 'green';
    
    device_tracker.tv_living_room:
      templates: &green_color
        icon_color: >
          if (state === 'home') return 'green';
          return 'steelblue';
    
    device_tracker.tv_bedroom:
      templates: *green_color
    
# Use entity_picture based on state. This template has no guard, so the state can be
# 'unknown'; have an 'unknown.png' in the same folder to cover that case.
    device_tracker.cable_modem:
      templates:
        entity_picture: >
          return '/local/devices/cable_modem_' + state + '.png'
    
    sensor.current_tariff:
      templates:
        icon: >
          if (state === '1') return 'mdi:numeric-1-box-multiple-outline';
          if (state === '2') return 'mdi:numeric-2-box-multiple-outline';
          return 'mdi:fire';
        icon_color: >
          if (state === '1') return 'green';
          return 'orange';

##########################################################################################
# Customize using attributes of States
##########################################################################################

# using an attribute (of the local entity)
    sensor.smart_meter:
      templates:
        icon_color: >
          if (attributes.power > 3000) return 'red';
          return green;

# using an attribute of another (global) entity
    sensor.power_consumption:
      templates:
        icon_color: >
          if (entities['sensor.smart_meter'].attributes.power > 3000) return 'red';
          return green;

##########################################################################################
# Some extravaganza ;-)
##########################################################################################

    sensor.owm_wind_bearing:
      templates: &direction_icon
        icon: >
          var icons = ['mdi:arrow-down','mdi:arrow-bottom-left','mdi:arrow-left',
                       'mdi:arrow-top-left','mdi:arrow-up','mdi:arrow-top-right',
                       'mdi:arrow-right','mdi:arrow-bottom-right'];
          var quadrant = Math.round(Number(state)/45);
          if (quadrant < icons.length) return icons[quadrant];
          return 'mdi:arrow-down';

# LEGACY EXAMPLE: not recommended for new configurations — Home Assistant resolves
# display names from the entity registry (since 2026.11), which this template cannot
# affect. The attribute is still templated, but Home Assistant does not display it,
# and custom-ui does not re-introduce that display on the new architecture.
# See HA's naming recommendations:
# https://www.home-assistant.io/docs/configuration/customizing-entities/#recommendations-on-entity-naming-and-related-elements
# HA's replacements for friendly_name in templates are entity_name(), device_name()
# and area_name(), introduced with the 2026.11 naming change:
# https://www.home-assistant.io/blog/2026/11/04/release-202611/
# WARNING: templating a name from state re-renders every card title on every state
# change of that entity — costly for frequently updating entities.
# Shown only as a reference for the template techniques (glob customization, `/_/g`
# replace, escaped quotes in the returned value).
    sensor.*_sensor_light_level_raw:
      templates:
        friendly_name: >
          function capitalizeFirstLetter(string) {
              return string.charAt(0).toUpperCase() + string.slice(1).toLowerCase();
              }
          var id = entity.entity_id.split('.')[1].split('_sensor_light_level_raw')[0].replace(/_/g,' ');
          var id = capitalizeFirstLetter(id);
          if (state < 1) return id + ': dark';
          if (state < 3000 ) return id + ': bright moonlight';
          if (state < 10000) return id + ': night light';
          if (state < 17000) return id + ': dimmed light';
          if (state < 22000) return id + ': \'cosy\' living room';
          if (state < 25500 ) return id + ': \'normal\' non-task light';
          if (state < 28500) return id + ': working / reading';
          if (state < 33000) return id + ': inside daylight';
          if (state < 40000) return id + ': maximum to avoid glare';
          if (state < 51000) return id + ': clear daylight';
          return id + ': direct sunlight';
    
    input_select.sound_bite_player:
      templates: &player_icon
        icon: >
          var player = {
            'Hub':'mdi:tablet-dashboard',
            'Living room':'mdi:sofa',
            'Hall':'mdi:transit-transfer',
            'Bedroom':'mdi:bed',
            'Hobby room':'mdi:xbox',
            'Gym':'mdi:dumbbell',
            'Office':'mdi:desktop-mac',
            'Kids room':'mdi:human-child',
            'Phone':'mdi:cellphone-iphone'};
          return player[state] ? player[state] : 'mdi:radio-tower';

# test if a string contains another string, or test for 2 strings, and select an entity_picture
# https://community.home-assistant.io/t/add-service-integration-reload/231940/52?u=mariusthvdb

    input_select.select_integration:
      templates:
        entity_picture: >
          var path = '/local/images/integrations/';
          return state.includes('Weather')
                 ? path + 'weather.png'
                 : state.includes('Light') ? path + 'light.png'
                 : path + state.toLowerCase() + '.png';

# Dont want to use a lot of 'if' statements, but calculate based on entity? That's fine, you can use any valid
# CCS color value, and template away:

    sensor.internet_upload:
      icon: mdi:arrow-up
      templates:
        icon_color: >
          var hue = Math.round(Number(state)/1000*240);
          return 'hsl(' + hue + ',80%,50%)';

# or
    sensor.internet_download:
      icon: mdi:arrow-down
      templates:
        icon_color: >
          var r = Math.round(Number(state)/1000*240);
          return 'rgb(' + r + ',200,0)';

# the above rgb() template is not very useful, but it is shown for illustrating purposes.

# customize based on the state of another entity:
    input_boolean.flash_color:
      templates:
        icon: >
          if (state === 'on') return 'mdi:alarm-light';
          return 'mdi:alarm-light-outline';
        icon_color: >
          if (state === 'on') return entities['input_select.select_flash_color'].state.toLowerCase();
          return 'steelblue';

    sensor.*_battery:
      templates:
        icon_color: >
          if (['unavailable', 'unknown'].includes(state)) return 'brown';
          if (state <= Number(entities['input_number.battery_warning_level'].state)) return 'orange';
          if (state <= Number(entities['input_number.battery_alert_level'].state)) return 'red';
          return 'green';

##########################################################################################
# Even template the unit_of_measurement (with a guard for the startup sequence)
##########################################################################################

     binary_sensor.ha_update_available:
      templates:
        unit_of_measurement: >
          if (entities['sensor.ha_available_version']) return entities['sensor.ha_available_version'].state;
          return 'starting up';

 # or
       templates:
        unit_of_measurement: ${entities['sensor.ha_latest_version'].state}

 # Note the reference to the other entity using `entities[].state` is different from the JS templates used in eg
 # custom button-card, where a syntax with `states[].state` is used
```

### Ternary notation

Alternatively, you can use the ternary notation, which makes for neat and short templates
```yaml
    switch.tester:
      templates:
        icon: >
          return state === 'on' ? 'mdi:test-tube' : 'mdi:test-tube-off';
        <<: &state_color
          icon_color: >
            return state === 'on' ? 'var(--primary-color)' : 'grey';
```

The same media-source entity pictures from the example above, as a ternary: custom-ui
resolves the media-source URIs and serves the picture from your media share
(released in 20261221, background: TECHNICAL.md#media-source-resolution).
```yaml
  customize_glob:
    person:
      templates:
        entity_picture: >
          var id = entity.entity_id.split('.')[1];
          var path = 'media-source://media_source/local/images/family/';
          return state === 'not_home' || state === 'unknown'
          ? path + id + '_not_home.png' : path + id + '.jpg';
```

### Single line notation
Though above templates all use my preferred syntax of the multiline notation, they can
also be written on single lines.

```yaml
homeassistant:
  customize_domain:
    device_tracker:
      templates:
        icon_color: if (state === 'home') return 'green'; return 'purple';

  customize:
    binary_sensor.updater:
      templates:
        icon_color: if (state === 'on') return 'red'; return 'green';

    device_tracker.hall:
      templates:
        icon_color: if (state === 'home') return 'green'; return 'orange';
        icon: if (state == 'home') return 'mdi:speaker-wireless'; return 'mdi:speaker-off';

    person.marius:
      templates:
        entity_picture: return '/local/images/family/marius_bmj_' + state + '.png';
```
