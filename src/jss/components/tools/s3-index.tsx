// @ts-nocheck
/**
 * Tools §AG Stream 3 — category index (#19–#43).
 *
 * The COORDINATOR mounts these panels in the Tools area of the app
 * (App.tsx is shared — the coordinator adds the mount in one pass):
 *   import { FitnessToolsPanel, CalculatorToolsPanel, ConverterToolsPanel } from './components/tools/s3-index';
 *
 * Categories:
 * - Fitness & health (#19–#27): BMI, Calorie, Water, Heart Rate
 *   (honest-unavailable measurement + watch-reading log), Workout
 *   Timer, Exercise Counter, Sleep, Pace, Body Measurements.
 * - Calculators (#28–#36): Scientific, Percentage, EMI (already
 *   existed — surfaced), Interest, Profit & Loss, GST/Tax (income tax
 *   already existed — surfaced; GST is new), Split Bill, Unit Price,
 *   Discount.
 * - Converters (#37–#43): Length, Weight, Temperature, Speed, Area
 *   (incl. kanal/marla/acre), Volume, Currency (live only).
 */

import type { SectionProps } from '../_shared/SectionKit';
import {
  BmiPanel,
  CaloriePanel,
  WaterPanel,
  HeartRatePanel,
  WorkoutPanel,
  ExercisePanel,
  SleepPanel,
  PacePanel,
  MeasurementsPanel,
} from './s3-fitness';
import {
  ScientificPanel,
  PercentagePanel,
  EmiPanel,
  InterestPanel,
  ProfitLossPanel,
  GstTaxPanel,
  SplitBillPanel,
  UnitPricePanel,
  DiscountPanel,
} from './s3-calculators';
import {
  LengthPanel,
  WeightPanel,
  TemperaturePanel,
  SpeedPanel,
  AreaPanel,
  VolumePanel,
  CurrencyPanel,
} from './s3-converters';

export { BmiPanel, CaloriePanel, WaterPanel, HeartRatePanel, WorkoutPanel, ExercisePanel, SleepPanel, PacePanel, MeasurementsPanel } from './s3-fitness';
export { ScientificPanel, PercentagePanel, EmiPanel, InterestPanel, ProfitLossPanel, GstTaxPanel, SplitBillPanel, UnitPricePanel, DiscountPanel } from './s3-calculators';
export { LengthPanel, WeightPanel, TemperaturePanel, SpeedPanel, AreaPanel, VolumePanel, CurrencyPanel } from './s3-converters';
export { useToolGate, ToolCard, ToolForm } from './s3-shared';

export function FitnessToolsPanel(props: SectionProps) {
  return (
    <div data-testid="tools-s3-fitness">
      <h2>Fitness &amp; Health</h2>
      <BmiPanel {...props} />
      <CaloriePanel {...props} />
      <WaterPanel {...props} />
      <HeartRatePanel {...props} />
      <WorkoutPanel {...props} />
      <ExercisePanel {...props} />
      <SleepPanel {...props} />
      <PacePanel {...props} />
      <MeasurementsPanel {...props} />
    </div>
  );
}

export function CalculatorToolsPanel(props: SectionProps) {
  return (
    <div data-testid="tools-s3-calculators">
      <h2>Calculators</h2>
      <ScientificPanel {...props} />
      <PercentagePanel {...props} />
      <EmiPanel {...props} />
      <InterestPanel {...props} />
      <ProfitLossPanel {...props} />
      <GstTaxPanel {...props} />
      <SplitBillPanel {...props} />
      <UnitPricePanel {...props} />
      <DiscountPanel {...props} />
    </div>
  );
}

export function ConverterToolsPanel(props: SectionProps) {
  return (
    <div data-testid="tools-s3-converters">
      <h2>Unit Converters</h2>
      <LengthPanel {...props} />
      <WeightPanel {...props} />
      <TemperaturePanel {...props} />
      <SpeedPanel {...props} />
      <AreaPanel {...props} />
      <VolumePanel {...props} />
      <CurrencyPanel {...props} />
    </div>
  );
}

/** All 25 Stream-3 panels in one place (fitness 9 + calculators 9 + converters 7). */
export function ToolsS3Panel(props: SectionProps) {
  return (
    <div data-testid="tools-s3">
      <FitnessToolsPanel {...props} />
      <CalculatorToolsPanel {...props} />
      <ConverterToolsPanel {...props} />
    </div>
  );
}

/**
 * Tool-number key maps (Stage C5 — pins the #19–#43 inventory so a
 * panel removal fails loudly in tests/tool-inventory-count.test.ts).
 * Fitness #19–#27, calculators #28–#36, converters #37–#43.
 */
export const TOOLS_S3_PANEL_KEYS: Record<string, number[]> = {
  fitness: [19, 20, 21, 22, 23, 24, 25, 26, 27],
  calculators: [28, 29, 30, 31, 32, 33, 34, 35, 36],
  converters: [37, 38, 39, 40, 41, 42, 43],
};
