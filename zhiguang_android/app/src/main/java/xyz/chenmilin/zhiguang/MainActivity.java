package xyz.chenmilin.zhiguang;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private static final int PICK_FILE = 20;
    private final SitePolicy policy = new SitePolicy(BuildConfig.API_ORIGIN);
    private WebView web;
    private ProgressBar progress;
    private LinearLayout failure;
    private TextView failureMessage;
    private String retryUrl = BuildConfig.API_ORIGIN + "/";
    private ValueCallback<Uri[]> pendingFile;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout frame = new FrameLayout(this);
        web = new WebView(this);
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setVisibility(View.GONE);
        frame.addView(progress, new FrameLayout.LayoutParams(-1, dp(3), Gravity.TOP));
        failure = new LinearLayout(this);
        failure.setGravity(Gravity.CENTER);
        failure.setOrientation(LinearLayout.VERTICAL);
        failure.setPadding(dp(24), dp(24), dp(24), dp(24));
        failure.setBackgroundColor(0xfff6f2e9);
        failure.setVisibility(View.GONE);
        failureMessage = new TextView(this);
        failureMessage.setTextSize(17);
        failureMessage.setGravity(Gravity.CENTER);
        failure.addView(failureMessage);
        Button retry = new Button(this);
        retry.setText("重新加载");
        retry.setOnClickListener(v -> { failure.setVisibility(View.GONE); web.loadUrl(retryUrl); });
        failure.addView(retry);
        frame.addView(failure, new FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);
        configureWeb();
        if (state == null || web.restoreState(state) == null) web.loadUrl(retryUrl);
    }

    private void configureWeb() {
        WebSettings settings = web.getSettings();
        // The existing site is a single-page app. Do not expose a JavaScript bridge.
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                String target = request.getUrl().toString();
                if (policy.staysInApp(target)) return false;
                if (policy.opensInBrowser(target) && request.hasGesture()) openBrowser(target);
                return true;
            }

            @Override public void onPageStarted(WebView view, String target, android.graphics.Bitmap icon) {
                if (policy.staysInApp(target)) retryUrl = target;
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showFailure("无法打开知光，请检查网络连接。");
            }

            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 500) {
                    showFailure("知光暂时无法访问（" + response.getStatusCode() + "）。");
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value >= 100 ? View.GONE : View.VISIBLE);
            }

            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!policy.staysInApp(view.getUrl())) { callback.onReceiveValue(null); return true; }
                cancelFile();
                pendingFile = callback;
                try {
                    startActivityForResult(params.createIntent(), PICK_FILE);
                } catch (ActivityNotFoundException unavailable) {
                    cancelFile();
                    Toast.makeText(MainActivity.this, "找不到系统文件选择器。", Toast.LENGTH_SHORT).show();
                }
                return true;
            }
        });
        // Signed public downloads may open in a browser. WebView-only sessions are not shared.
        web.setDownloadListener((url, ua, disposition, type, size) -> {
            if (policy.staysInApp(url) || policy.opensInBrowser(url)) openBrowser(url);
        });
    }

    private void showFailure(String message) {
        failureMessage.setText(message);
        failure.setVisibility(View.VISIBLE);
    }

    private void openBrowser(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException unavailable) {
            Toast.makeText(this, "没有可用的浏览器。", Toast.LENGTH_SHORT).show();
        }
    }

    private void cancelFile() {
        if (pendingFile != null) {
            pendingFile.onReceiveValue(null);
            pendingFile = null;
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE || pendingFile == null) return;
        Uri[] chosen = WebChromeClient.FileChooserParams.parseResult(result, data);
        // Android pickers issue temporary grants. Never pass app-private file paths to the page.
        if (chosen != null) {
            for (Uri uri : chosen) {
                if (uri == null || !"content".equals(uri.getScheme())) { chosen = null; break; }
            }
        }
        pendingFile.onReceiveValue(chosen);
        pendingFile = null;
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        if (web != null) web.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) {
            failure.setVisibility(View.GONE);
            web.goBack();
        } else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        cancelFile();
        if (web != null) {
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
