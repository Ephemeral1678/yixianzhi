package com.yixianzhi.app;

import android.app.Activity;
import com.alipay.sdk.app.PayTask;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.tencent.mm.opensdk.modelpay.PayReq;
import com.tencent.mm.opensdk.openapi.IWXAPI;
import com.tencent.mm.opensdk.openapi.WXAPIFactory;

@CapacitorPlugin(name = "Payment")
public class PaymentPlugin extends Plugin {
    @PluginMethod public void consumeCancel(PluginCall call) {
        android.content.SharedPreferences prefs = getActivity().getSharedPreferences("checkout", 0);
        String order = call.getString("orderId", "");
        boolean cancelled = !order.isEmpty() && order.equals(prefs.getString("cancelled", ""));
        if (cancelled) prefs.edit().remove("cancelled").apply();
        JSObject result = new JSObject();
        result.put("cancelled", cancelled);
        call.resolve(result);
    }
    @PluginMethod public void pay(PluginCall call) {
        Activity activity = getActivity();
        String channel = call.getString("channel", "");
        if ("alipay".equals(channel)) {
            final String info = call.getString("orderInfo", "");
            if (info.isEmpty()) { call.reject("下单失败"); return; }
            new Thread(() -> {
                try {
                    String code = new PayTask(activity).payV2(info, true).get("resultStatus");
                    JSObject result = new JSObject();
                    result.put("cancelled", "6001".equals(code));
                    call.resolve(result);
                } catch (Exception e) { call.reject("无法打开支付宝"); }
            }).start();
            return;
        }
        if (!"wechat".equals(channel)) { call.reject("不支持的支付方式"); return; }
        activity.runOnUiThread(() -> {
            try {
                PayReq req = new PayReq();
                req.appId = call.getString("appId");
                req.extData = call.getString("orderId", "");
                req.partnerId = call.getString("partnerId");
                req.prepayId = call.getString("prepayId");
                req.packageValue = call.getString("packageValue");
                req.nonceStr = call.getString("nonceStr");
                req.timeStamp = call.getString("timeStamp");
                req.sign = call.getString("sign");
                IWXAPI api = WXAPIFactory.createWXAPI(activity, req.appId, true);
                if (!api.isWXAppInstalled()) { call.reject("请先安装微信"); return; }
                activity.getSharedPreferences("checkout", 0).edit().putString("appId", req.appId).remove("cancelled").apply();
                api.registerApp(req.appId);
                if (!api.sendReq(req)) { call.reject("无法打开微信支付"); return; }
                JSObject result = new JSObject();
                result.put("launched", true);
                call.resolve(result);
            } catch (Exception e) { call.reject("无法打开微信支付"); }
        });
    }
}
