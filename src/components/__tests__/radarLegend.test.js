jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');

const React = require('react');
const renderer = require('react-test-renderer');

const {
  RADAR_LEGENDS,
  describeLegend,
  radarLegendFor,
} = require('../../utils/radarLegend');
const {RadarLegend} = require('../RadarLegend');
const {getThemeColors} = require('../../theme/design');

const themeColors = getThemeColors(true);

/** Every legend the map can paint, pinned so a provider change cannot drift. */
describe('radar legend keys', () => {
  it('pins the NEXRAD reflectivity key', () => {
    expect(radarLegendFor({overlayMode: 'radar', providerId: 'nexrad'}))
      .toMatchInlineSnapshot(`
      {
        "bands": [
          {
            "color": "#04e9e7",
            "label": "5",
          },
          {
            "color": "#019ff4",
            "label": "20",
          },
          {
            "color": "#0300f4",
            "label": "30",
          },
          {
            "color": "#02fd02",
            "label": "40",
          },
          {
            "color": "#01c501",
            "label": "50",
          },
          {
            "color": "#fd0000",
            "label": "60+",
          },
        ],
        "description": "Radar echo strength from the nearest NEXRAD station. 20 dBZ is drizzle, 40 dBZ is moderate rain, 50 dBZ and above is heavy rain or hail.",
        "id": "nexrad",
        "title": "Reflectivity",
        "unit": "dBZ",
      }
    `);
  });

  it('pins the DWD reflectivity key as the same dBZ scale', () => {
    const dwd = radarLegendFor({overlayMode: 'radar', providerId: 'dwd'});
    const nexrad = radarLegendFor({overlayMode: 'radar', providerId: 'nexrad'});

    expect(dwd.unit).toBe('dBZ');
    expect(dwd.bands).toEqual(nexrad.bands);
    expect(dwd.id).toBe('dwd');
    expect(dwd.description).toContain('DWD');
  });

  it('pins the ECCC rain key in mm/h', () => {
    expect(
      radarLegendFor({
        overlayMode: 'radar',
        providerId: 'eccc',
        precipType: 'rain',
      }),
    ).toMatchInlineSnapshot(`
      {
        "bands": [
          {
            "color": "#b3f0ff",
            "label": "0.1",
          },
          {
            "color": "#3fa9f5",
            "label": "2.5",
          },
          {
            "color": "#1a6fd4",
            "label": "7.5",
          },
          {
            "color": "#f5c542",
            "label": "15",
          },
          {
            "color": "#e33d3d",
            "label": "25+",
          },
        ],
        "description": "Precipitation rate from the ECCC rain composite. Under 2.5 mm/h is light rain, 7.5 mm/h is steady rain, 15 mm/h and above is a downpour.",
        "id": "eccc-rain",
        "title": "Rain rate",
        "unit": "mm/h",
      }
    `);
  });

  it('pins the ECCC snow key in cm/h', () => {
    expect(
      radarLegendFor({
        overlayMode: 'radar',
        providerId: 'eccc',
        precipType: 'snow',
      }),
    ).toMatchInlineSnapshot(`
      {
        "bands": [
          {
            "color": "#e8f4ff",
            "label": "0.1",
          },
          {
            "color": "#a9cdf0",
            "label": "1",
          },
          {
            "color": "#6da2d8",
            "label": "2.5",
          },
          {
            "color": "#3a6ea5",
            "label": "5+",
          },
        ],
        "description": "Snowfall rate from the ECCC snow composite, in centimetres of snow per hour (not water equivalent). 2.5 cm/h and above is heavy snow.",
        "id": "eccc-snow",
        "title": "Snow rate",
        "unit": "cm/h",
      }
    `);
  });

  it('pins a distinct key for satellite, which has no precipitation scale', () => {
    expect(radarLegendFor({overlayMode: 'satellite'})).toMatchInlineSnapshot(`
      {
        "bands": [
          {
            "color": "#f4f7fb",
            "label": "thick",
          },
          {
            "color": "#b8c4d4",
            "label": "medium",
          },
          {
            "color": "#6f7d90",
            "label": "thin",
          },
          {
            "color": "#2b3138",
            "label": "clear",
          },
        ],
        "description": "Infrared/visible imagery from NASA GIBS, not precipitation. Dark areas are warm or clear surfaces; bright white is high, cold cloud tops, which is where storms sit.",
        "id": "gibs-satellite",
        "title": "Cloud brightness",
        "unit": "grayscale",
      }
    `);
  });

  it('returns null when radar is selected but no provider covers the region', () => {
    expect(radarLegendFor({overlayMode: 'radar', providerId: null})).toBeNull();
    expect(
      radarLegendFor({overlayMode: 'radar', providerId: undefined}),
    ).toBeNull();
  });

  it('keeps every legend reachable through RADAR_LEGENDS', () => {
    expect(Object.keys(RADAR_LEGENDS)).toEqual([
      'nexrad',
      'dwd',
      'eccc-rain',
      'eccc-snow',
      'gibs-satellite',
    ]);
    expect(RADAR_LEGENDS['eccc-snow'].unit).toBe('cm/h');
    expect(RADAR_LEGENDS['eccc-rain'].unit).toBe('mm/h');
  });

  it('states the unit and the full scale in the accessibility text', () => {
    const text = describeLegend(RADAR_LEGENDS.nexrad);

    expect(text).toContain('Reflectivity legend, dBZ');
    expect(text).toContain('40 dBZ');
    expect(text).toContain('heavy rain or hail');
  });
});

function collectText(node) {
  const parts = [];
  const walk = (value) => {
    if (value === null || value === undefined || value === false) return;
    if (typeof value === 'string' || typeof value === 'number') {
      parts.push(String(value));
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (value.children) walk(value.children);
  };
  walk(node);
  // Text nodes keep their own spacing; joining with a space would insert gaps
  // around the interpolated separators React renders separately.
  return parts.join('');
}

function findByAccessibilityLabel(tree, label) {
  return tree.root.findAll((node) => node.props?.accessibilityLabel === label);
}

describe('RadarLegend', () => {
  it('renders a collapsed chip that names the scale', () => {
    let tree;
    renderer.act(() => {
      tree = renderer.create(
        <RadarLegend
          themeColors={themeColors}
          overlayMode="radar"
          providerId="nexrad"
          frameLabel="2:40 PM"
        />,
      );
    });

    expect(collectText(tree.toJSON())).toContain('Reflectivity · dBZ');
    // Collapsed: the per-band scale and the description are not rendered.
    expect(collectText(tree.toJSON())).not.toContain('heavy rain or hail');

    const chip = findByAccessibilityLabel(
      tree,
      'Show Reflectivity legend, dBZ',
    );
    // TouchableOpacity forwards the label to its host view, so the same label
    // shows up on more than one node; any of them is the toggle.
    expect(chip.length).toBeGreaterThan(0);
    expect(chip[0].props.accessibilityState).toEqual({expanded: false});
  });

  it('includes the frame timestamp in the accessibility label', () => {
    let tree;
    renderer.act(() => {
      tree = renderer.create(
        <RadarLegend
          themeColors={themeColors}
          overlayMode="satellite"
          frameLabel="Now"
        />,
      );
    });

    const [container] = tree.root.findAll(
      (node) =>
        typeof node.props?.accessibilityLabel === 'string' &&
        node.props.accessibilityLabel.startsWith('Cloud brightness legend'),
    );

    expect(container.props.accessibilityLabel).toContain('Showing Now.');
  });

  it('expands to the bands, their units and the frame on tap', () => {
    let tree;
    renderer.act(() => {
      tree = renderer.create(
        <RadarLegend
          themeColors={themeColors}
          overlayMode="radar"
          providerId="eccc"
          precipType="snow"
          frameLabel="1:10 PM"
        />,
      );
    });

    renderer.act(() => {
      findByAccessibilityLabel(
        tree,
        'Show Snow rate legend, cm/h',
      )[0].props.onPress();
    });

    const text = collectText(tree.toJSON());
    expect(text).toContain('cm/h');
    expect(text).toContain('not water equivalent');
    expect(text).toContain('Frame: 1:10 PM');
    expect(
      findByAccessibilityLabel(tree, 'Hide Snow rate legend').length,
    ).toBeGreaterThan(0);
  });

  it('renders nothing when no legend applies', () => {
    let tree;
    renderer.act(() => {
      tree = renderer.create(
        <RadarLegend
          themeColors={themeColors}
          overlayMode="radar"
          providerId={null}
        />,
      );
    });

    expect(tree.toJSON()).toBeNull();
  });
});
