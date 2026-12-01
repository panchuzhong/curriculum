const ONLINE_KEYWORDS = ['线上', '网课', '在线', 'online'];

export async function geocodeAddress(address) {
  if (ONLINE_KEYWORDS.some(k => address.toLowerCase().includes(k))) return { lat: null, lng: null };
  const key = process.env.AMAP_KEY;
  if (!key) throw new Error('AMAP_KEY not configured');
  const url = `https://restapi.amap.com/v3/geocode/geo?key=${encodeURIComponent(key)}&address=${encodeURIComponent(address)}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) throw new Error(`Geocoding HTTP ${resp.status}`);
  const data = await resp.json();
  if (data.status !== '1' || !data.geocodes?.length) {
    if (data.info?.includes('ENGINE_RESPONSE')) return { lat: null, lng: null, error: '未找到该地点的经纬度（地址无法识别，请尝试更详细的地名）' };
    const amapErrors = {
      '10001': '地理编码服务配置错误，请联系管理员',
      '10003': '地理编码服务配置错误，请联系管理员',
      '10005': '地理编码服务配置错误，请联系管理员',
      INVALID_USER_IP: '地理编码服务配置错误，请联系管理员',
      INVALID_USER_KEY: '地理编码服务配置错误，请联系管理员',
    };
    const mapped = (Object.hasOwn(amapErrors, data.infocode) && amapErrors[data.infocode])
      || (Object.hasOwn(amapErrors, data.info) && amapErrors[data.info]);
    return { lat: null, lng: null, error: mapped || '未找到该地点的经纬度' };
  }
  const location = data.geocodes[0]?.location;
  const parts = typeof location === 'string' ? location.split(',') : [];
  if (parts.length !== 2 || parts.some(s => !s.trim())) {
    return { lat: null, lng: null, error: '地理编码服务返回了无效坐标' };
  }
  const [lng, lat] = parts.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { lat: null, lng: null, error: '地理编码服务返回了无效坐标' };
  }
  return { lat, lng };
}
