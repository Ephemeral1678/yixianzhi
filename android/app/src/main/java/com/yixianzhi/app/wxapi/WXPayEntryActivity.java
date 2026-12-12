package com.yixianzhi.app.wxapi;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import com.tencent.mm.opensdk.modelbase.BaseReq;
import com.tencent.mm.opensdk.modelbase.BaseResp;
import com.tencent.mm.opensdk.modelpay.PayResp;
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
    @Override public void onResp(BaseResp resp) {
        if (resp instanceof PayResp && resp.errCode == BaseResp.ErrCode.ERR_USER_CANCEL) {
            String order = ((PayResp) resp).extData;
            if (order != null && order.matches("[a-f0-9]{32}")) {
                getSharedPreferences("checkout", 0).edit().putString("cancelled", order).apply();
            }
        }
        finish();
    }
}
