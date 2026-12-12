package com.yixianzhi.app.wxapi;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import com.tencent.mm.opensdk.modelbase.BaseReq;
import com.tencent.mm.opensdk.modelbase.BaseResp;
import com.tencent.mm.opensdk.openapi.IWXAPIEventHandler;
import com.tencent.mm.opensdk.openapi.WXAPIFactory;

// A return from the wallet only triggers a server lookup on resume.
public class WXPayEntryActivity extends Activity implements IWXAPIEventHandler {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        handle(getIntent());
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handle(intent);
    }
    private void handle(Intent intent) {
        String id = getSharedPreferences("checkout", 0).getString("appId", "");
        try {
            if (id.isEmpty() || !WXAPIFactory.createWXAPI(this, id, true).handleIntent(intent, this)) finish();
        } catch (Exception e) { finish(); }
    }
    @Override public void onReq(BaseReq req) { finish(); }
    @Override public void onResp(BaseResp resp) { finish(); }
}
