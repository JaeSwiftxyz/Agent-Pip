/** Where his window looks out. Only this rough position is ever sent. */
export type Town = { name: string; latitude: number; longitude: number };
/** `amount` is how hard it rains or snows and `cloud` how much of the sky is covered, both from 0 to 1. */
export type Weather = { kind: 'clear' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm'; amount: number; cloud: number };

const ask = async (url: string, fetchImpl: typeof fetch) => {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) }).catch(() => { throw new Error('Could not reach the weather service. Try again when you are online.'); });
  if (!response.ok) throw new Error(`The weather service is not answering just now (${response.status}).`);
  return response.json();
};

/** Towns with this name, as several places share one. */
export async function findTowns(name: string, fetchImpl: typeof fetch = fetch): Promise<Town[]> {
  const { results = [] } = await ask(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=${encodeURIComponent(name)}`, fetchImpl);
  return results.map(({ name, admin2, admin1, country, latitude, longitude }: any) => ({ name: [...new Set([name, admin2, admin1, country])].filter(Boolean).join(', ').slice(0, 120), latitude, longitude }));
}

/** From the World Meteorological Organization's codes. */
export const kindOf = (code: number): Weather['kind'] => code >= 95 ? 'storm' : code >= 85 || code >= 71 && code <= 77 ? 'snow' : code >= 51 ? 'rain' : code === 45 || code === 48 ? 'fog' : code >= 2 ? 'cloud' : 'clear';
/** How hard, by the same codes: drizzle, then rain, showers, snow and thunder, each from light to heavy. */
const AMOUNTS: Record<number, number> = { 51: .25, 53: .32, 55: .4, 56: .25, 57: .4, 61: .5, 63: .7, 65: 1, 66: .5, 67: 1, 80: .5, 81: .7, 82: 1, 71: .3, 73: .6, 75: 1, 77: .3, 85: .4, 86: 1, 95: .7, 96: .85, 99: 1 };

export async function readWeather({ latitude, longitude }: Town, fetchImpl: typeof fetch = fetch): Promise<Weather> {
  const { current } = await ask(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=weather_code,cloud_cover`, fetchImpl);
  return { kind: kindOf(current.weather_code), amount: AMOUNTS[current.weather_code] ?? 0, cloud: (current.cloud_cover ?? 50) / 100 };
}
