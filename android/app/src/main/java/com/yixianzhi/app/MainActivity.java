package com.yixianzhi.app;

import com.getcapacitor.BridgeActivity;
import com.alipay.sdk.app.EnvUtils;
import android.os.Bundle;
import android.webkit.WebSettings;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        if (BuildConfig.ALIPAY_SANDBOX) EnvUtils.setEnv(EnvUtils.EnvEnum.SANDBOX);
        registerPlugin(BackupPlugin.class);
        registerPlugin(PaymentPlugin.class);
        super.onCreate(savedInstanceState);
        getBridge().getWebView().getSettings().setMixedContentMode(
            BuildConfig.DEBUG ? WebSettings.MIXED_CONTENT_ALWAYS_ALLOW : WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    }
}
