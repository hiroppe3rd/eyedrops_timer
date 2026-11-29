function trimEnv(value) {
  return typeof value === "string" ? value.trim() : "";
}

// アプリ設定
export function getRuntimeConfig(envObj = globalThis.__EYEDROPS_ENV__) {
  return {
    googleClientId: trimEnv(envObj?.GOOGLE_CLIENT_ID),
    adsenseClientId: trimEnv(envObj?.ADSENSE_CLIENT_ID),
    adsenseSlots: {
      list: trimEnv(envObj?.ADSENSE_SLOT_LIST),
      complete: trimEnv(envObj?.ADSENSE_SLOT_COMPLETE),
      guide: trimEnv(envObj?.ADSENSE_SLOT_GUIDE),
    },
  };
}

export const CONFIG = getRuntimeConfig();
