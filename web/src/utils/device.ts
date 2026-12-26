let cachedLowPower: boolean | null = null;

const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
const SOFTWARE_RENDERER_RE = /swiftshader|llvmpipe|software|mesa|microsoft basic render/i;

export function isSoftwareWebGLRenderer(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined
): boolean {
  if (!gl) return false;
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const unmasked = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
      if (SOFTWARE_RENDERER_RE.test(unmasked)) return true;
    }
    const renderer = String(gl.getParameter(gl.RENDERER) ?? '');
    if (SOFTWARE_RENDERER_RE.test(renderer)) return true;
  } catch {
    // ignore WebGL parameter query restrictions
  }
  return false;
}

function probeSoftwareRendererOnce(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const gl =
      (canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) as WebGLRenderingContext | null);
    if (!gl) return true;
    const isSoft = isSoftwareWebGLRenderer(gl);
    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();
    return isSoft;
  } catch {
    return false;
  }
}

/**
 * Detects mobile devices, low-core / low-memory machines, or software WebGL
 * renderers (e.g. SwiftShader) so 3D scenes can safely disable MSAA / heavy AO.
 */
export function isLowPowerDevice(
  gl?: WebGLRenderingContext | WebGL2RenderingContext | null
): boolean {
  if (gl && isSoftwareWebGLRenderer(gl)) {
    cachedLowPower = true;
    return true;
  }
  if (cachedLowPower !== null) return cachedLowPower;
  if (typeof navigator === 'undefined') return false;

  const isMobile = MOBILE_UA_RE.test(navigator.userAgent || '');
  const lowCores =
    typeof navigator.hardwareConcurrency === 'number' &&
    navigator.hardwareConcurrency > 0 &&
    navigator.hardwareConcurrency <= 4;
  const deviceMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const lowMem = typeof deviceMem === 'number' && deviceMem > 0 && deviceMem <= 4;

  const isSoft = gl ? isSoftwareWebGLRenderer(gl) : probeSoftwareRendererOnce();

  cachedLowPower = isMobile || lowCores || lowMem || isSoft;
  return cachedLowPower;
}
