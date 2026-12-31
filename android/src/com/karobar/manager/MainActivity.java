package com.karobar.manager;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.content.ClipData;
import android.util.Base64;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

/** The Karobar Manager Android app. Internet is used only to sync data. */
public class MainActivity extends Activity {
    // A private address answered only by the APK. It keeps the same origin as version 1.2, so saved
    // settings and waiting entries survive the upgrade, and it is outside the old web cache.
    private static final String HOME = "https://izhar-9715184.github.io/karobar-app-local/";
    private WebView web;
    private static final int PICK = 1;
    private ValueCallback<Uri[]> picker;

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK || picker == null) return;
        picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picker = null;
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);   // lets the chosen logo picture be read
        s.setSupportMultipleWindows(false);
        web.setWebChromeClient(new WebChromeClient() {   // confirm() boxes and picking the logo picture
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                try {
                    startActivityForResult(params.createIntent(), PICK);
                } catch (Exception e) {
                    picker = null;
                    return false;
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            // Screens come from inside the APK. Nothing is downloaded to show them.
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (!url.startsWith(HOME)) return null;
                String path = r.getUrl().getLastPathSegment();
                String type = path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css"
                        : path.endsWith(".json") ? "application/json" : "text/html";
                try {
                    return new WebResourceResponse(type, "UTF-8", getAssets().open(path));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                if (url.startsWith(HOME)) return false;
                open(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));  // WhatsApp links etc.
                return true;
            }
        });
        web.loadUrl(HOME + "index.html");
    }

    private void open(Intent i) {
        try {
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "No app found to open this.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.appBack && window.appBack()", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    class Bridge {
        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void print() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    pm.print("Karobar", web.createPrintDocumentAdapter("Karobar"), new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                }
            });
        }

        // Sends a bill picture to WhatsApp or any other app the person picks.
        @JavascriptInterface
        public void shareImage(String png, String name, String text, final String phone) {
            try {
                File dir = ShareProvider.folder(MainActivity.this);
                File file = new File(dir, new File(name).getName());
                FileOutputStream out = new FileOutputStream(file);
                try {
                    out.write(Base64.decode(png, Base64.DEFAULT));
                } finally {
                    out.close();
                }
                Uri uri = new Uri.Builder().scheme("content").authority(ShareProvider.AUTHORITY).appendPath(file.getName()).build();
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("image/png");
                i.putExtra(Intent.EXTRA_STREAM, uri);
                i.putExtra(Intent.EXTRA_TEXT, text);
                i.setClipData(ClipData.newRawUri("", uri));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                // With a mobile number, go straight to that chat in WhatsApp (Business first).
                if (phone.matches("\\d{11,15}")) {
                    for (String app : new String[]{"com.whatsapp.w4b", "com.whatsapp"}) {
                        try {
                            startActivity(new Intent(i).setPackage(app).putExtra("jid", phone + "@s.whatsapp.net"));
                            return;
                        } catch (Exception e) {
                            // not installed: try the next one
                        }
                    }
                }
                open(Intent.createChooser(i, "Send bill").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            } catch (IOException e) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Toast.makeText(MainActivity.this, "Could not make the picture.", Toast.LENGTH_LONG).show();
                    }
                });
            }
        }

        @JavascriptInterface
        public void share(final String title, final String text) {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_SUBJECT, title);
            i.putExtra(Intent.EXTRA_TEXT, text);
            open(Intent.createChooser(i, title));
        }
    }
}
