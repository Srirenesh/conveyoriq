import type { TechnicalSpecs } from '@conveyoriq/shared';
import { Input } from '@/components/ui/primitives';

export function createEmptyTechnicalSpecs(): TechnicalSpecs {
  return {
    material_details: {
      material_name: '',
      bulk_density_kg_m3: null,
      unit_weight_kg: null,
      abrasiveness: 'medium',
      temperature_c: null,
      lump_size_mm: null,
    },
    capacity_requirements: {
      throughput_tph: null,
      units_per_hour: null,
      load_per_meter_kg: null,
    },
    dimensions: {
      length_mm: 5000,
      width_mm: 600,
      height_mm: 900,
      incline_deg: 0,
      roller_pitch_mm: null,
      screw_diameter_mm: null,
      pitch_mm: null,
      strands: null,
      stations: null,
    },
    speed: {
      speed_m_per_min: 18,
      operating_hours_per_day: 8,
    },
    environmental_requirements: {
      environment: 'indoor',
      ambient_temp_min_c: 5,
      ambient_temp_max_c: 45,
      ip_rating: 'IP54',
      hazardous_area: 'none',
    },
    operating_conditions: {
      duty_cycle: 'continuous',
      start_stop_frequency: 'low',
      reversible: false,
      accumulation_required: false,
    },
    special_requirements: {
      safety_guards: true,
      side_guides: false,
      notes: '',
    },
  };
}

function parseOptionalNumber(val: string): number | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function TechnicalSpecsForm({
  value,
  onChange,
}: {
  value: TechnicalSpecs;
  onChange: (next: TechnicalSpecs) => void;
}) {
  const updateSection = <K extends keyof TechnicalSpecs>(
    section: K,
    patch: Partial<TechnicalSpecs[K]>,
  ) => {
    onChange({
      ...value,
      [section]: {
        ...value[section],
        ...patch,
      },
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <section className="rounded border border-steel-200 bg-steel-50 p-3">
        <h3 className="mb-2 font-semibold text-steel-800">1. Dimensions & Geometry (mm / deg)</h3>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-steel-600">Length (mm)</label>
            <Input
              type="number"
              value={value.dimensions.length_mm ?? ''}
              onChange={(e) =>
                updateSection('dimensions', { length_mm: parseOptionalNumber(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Width (mm)</label>
            <Input
              type="number"
              value={value.dimensions.width_mm ?? ''}
              onChange={(e) =>
                updateSection('dimensions', { width_mm: parseOptionalNumber(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Working Height (mm)</label>
            <Input
              type="number"
              value={value.dimensions.height_mm ?? ''}
              onChange={(e) =>
                updateSection('dimensions', { height_mm: parseOptionalNumber(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Incline (deg)</label>
            <Input
              type="number"
              value={value.dimensions.incline_deg ?? ''}
              onChange={(e) =>
                updateSection('dimensions', { incline_deg: parseOptionalNumber(e.target.value) })
              }
            />
          </div>
        </div>
      </section>

      <section className="rounded border border-steel-200 bg-steel-50 p-3">
        <h3 className="mb-2 font-semibold text-steel-800">2. Material, Load & Speed</h3>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-steel-600">Handled Material</label>
            <Input
              value={value.material_details.material_name ?? ''}
              onChange={(e) =>
                updateSection('material_details', { material_name: e.target.value })
              }
              placeholder="Cartons / Aggregate / Pallets"
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Load per Metre (kg/m)</label>
            <Input
              type="number"
              value={value.capacity_requirements.load_per_meter_kg ?? ''}
              onChange={(e) =>
                updateSection('capacity_requirements', {
                  load_per_meter_kg: parseOptionalNumber(e.target.value),
                })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Throughput (TPH)</label>
            <Input
              type="number"
              value={value.capacity_requirements.throughput_tph ?? ''}
              onChange={(e) =>
                updateSection('capacity_requirements', {
                  throughput_tph: parseOptionalNumber(e.target.value),
                })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Speed (m/min)</label>
            <Input
              type="number"
              value={value.speed.speed_m_per_min ?? ''}
              onChange={(e) =>
                updateSection('speed', { speed_m_per_min: parseOptionalNumber(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Unit Weight (kg)</label>
            <Input
              type="number"
              value={value.material_details.unit_weight_kg ?? ''}
              onChange={(e) =>
                updateSection('material_details', {
                  unit_weight_kg: parseOptionalNumber(e.target.value),
                })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Bulk Density (kg/m3)</label>
            <Input
              type="number"
              value={value.material_details.bulk_density_kg_m3 ?? ''}
              onChange={(e) =>
                updateSection('material_details', {
                  bulk_density_kg_m3: parseOptionalNumber(e.target.value),
                })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Operating Hours/Day</label>
            <Input
              type="number"
              value={value.speed.operating_hours_per_day ?? ''}
              onChange={(e) =>
                updateSection('speed', {
                  operating_hours_per_day: parseOptionalNumber(e.target.value),
                })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Abrasiveness</label>
            <select
              value={value.material_details.abrasiveness ?? 'medium'}
              onChange={(e) =>
                updateSection('material_details', { abrasiveness: e.target.value })
              }
              className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-sm text-steel-900"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
        </div>
      </section>

      <section className="rounded border border-steel-200 bg-steel-50 p-3">
        <h3 className="mb-2 font-semibold text-steel-800">3. Environment, Duty & Special Notes</h3>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-steel-600">Environment</label>
            <select
              value={value.environmental_requirements.environment ?? 'indoor'}
              onChange={(e) =>
                updateSection('environmental_requirements', { environment: e.target.value })
              }
              className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-sm text-steel-900"
            >
              <option value="indoor">Indoor Industrial</option>
              <option value="outdoor">Outdoor Covered/Exposed</option>
              <option value="washdown">Food / Washdown</option>
              <option value="dusty">High Dust / Quarry</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Protection Rating</label>
            <Input
              value={value.environmental_requirements.ip_rating ?? 'IP54'}
              onChange={(e) =>
                updateSection('environmental_requirements', { ip_rating: e.target.value })
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-steel-600">Duty Cycle</label>
            <select
              value={value.operating_conditions.duty_cycle ?? 'continuous'}
              onChange={(e) =>
                updateSection('operating_conditions', { duty_cycle: e.target.value })
              }
              className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-sm text-steel-900"
            >
              <option value="continuous">Continuous</option>
              <option value="intermittent">Intermittent</option>
              <option value="heavy_24x7">Heavy 24/7</option>
            </select>
          </div>
          <div className="flex flex-col justify-end gap-1 pb-1">
            <label className="flex items-center gap-1.5 text-steel-700">
              <input
                type="checkbox"
                checked={Boolean(value.special_requirements.safety_guards)}
                onChange={(e) =>
                  updateSection('special_requirements', { safety_guards: e.target.checked })
                }
              />
              Safety Guards Required
            </label>
            <label className="flex items-center gap-1.5 text-steel-700">
              <input
                type="checkbox"
                checked={Boolean(value.special_requirements.side_guides)}
                onChange={(e) =>
                  updateSection('special_requirements', { side_guides: e.target.checked })
                }
              />
              Adjustable Side Guides
            </label>
          </div>
        </div>
        <div className="mt-2.5">
          <label className="mb-1 block text-steel-600">Special Requirements / Standards Notes</label>
          <textarea
            rows={2}
            value={value.special_requirements.notes ?? ''}
            onChange={(e) => updateSection('special_requirements', { notes: e.target.value })}
            placeholder="e.g. Food-grade PU belt, emergency pull-cord switch, stainless frame..."
            className="w-full rounded border border-steel-300 bg-white px-2.5 py-1.5 text-xs text-steel-900 focus:border-accent-600 focus:outline-none"
          />
        </div>
      </section>
    </div>
  );
}
