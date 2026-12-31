/**
 * WMO weather interpretation codes as Open-Meteo publishes them with daily.weather_code.
 *
 * WEATHER_FORECAST_VERIFY_GENERAL declares a condition field, and a code number is not a
 * condition. The labels below are the ones the WMO table gives each code, copied rather than
 * guessed, so a row that states a condition can be checked against the code it came from.
 */

const LABELS = new Map([
  [0, 'clear sky'],
  [1, 'mainly clear'],
  [2, 'partly cloudy'],
  [3, 'overcast'],
  [45, 'fog'],
  [48, 'depositing rime fog'],
  [51, 'light drizzle'],
  [53, 'moderate drizzle'],
  [55, 'dense drizzle'],
  [56, 'light freezing drizzle'],
  [57, 'dense freezing drizzle'],
  [61, 'slight rain'],
  [63, 'moderate rain'],
  [65, 'heavy rain'],
  [66, 'light freezing rain'],
  [67, 'heavy freezing rain'],
  [71, 'slight snow fall'],
  [73, 'moderate snow fall'],
  [75, 'heavy snow fall'],
  [77, 'snow grains'],
  [80, 'slight rain showers'],
  [81, 'moderate rain showers'],
  [82, 'violent rain showers'],
  [85, 'slight snow showers'],
  [86, 'heavy snow showers'],
  [95, 'thunderstorm'],
  [96, 'thunderstorm with slight hail'],
  [99, 'thunderstorm with heavy hail']
]);

/** The WMO label for a code, or a value that says the code was not in the table. */
export function wmoCondition(code) {
  if (code === null || code === undefined || code === '') return 'not reported';
  const n = Number(code);
  if (!Number.isInteger(n)) return 'not reported';
  return LABELS.get(n) ?? `unmapped WMO code ${n}`;
}

export const WMO_CODES = LABELS;
