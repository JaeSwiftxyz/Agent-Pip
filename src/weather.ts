/** Where his window looks out. Only this rough position is ever sent. */
export type Town = { name: string; latitude: number; longitude: number };
export type Weather = { kind: 'clear' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm'; day: boolean };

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

export async function readWeather({ latitude, longitude }: Town, fetchImpl: typeof fetch = fetch): Promise<Weather> {
  const { current } = await ask(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=weather_code,is_day`, fetchImpl);
  return { kind: kindOf(current.weather_code), day: current.is_day === 1 };
}
