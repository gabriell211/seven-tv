package com.seven.tv.mobile;

import android.content.Context;
import android.graphics.*;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;
import androidx.core.graphics.PathParser;

/** The same white Seven mark and rising purple tide as the catalog loader. */
public final class WaveMark extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path mark = PathParser.createPathFromPathData(
        "M8 7h44c7 0 10 7 6 13L31 58c-2 3-7 3-10 0l-7-7 26-31H8c-6 0-7-5-4-9z");
    private final Path wave = new Path();
    private final Shader fill = new LinearGradient(0, 0, 10, 64,
        0xFFDF89FF, 0xFF7024E9, Shader.TileMode.CLAMP);

    public WaveMark(Context context, AttributeSet attrs) { super(context, attrs); }

    @Override protected void onDraw(Canvas canvas) {
        float t = SystemClock.uptimeMillis() % 2800 / 2800f;
        canvas.save();
        canvas.scale(getWidth() / 64f, getHeight() / 64f);
        paint.setShader(null);
        paint.setColor(Color.WHITE);
        canvas.drawPath(mark, paint);
        canvas.clipPath(mark);
        wave.reset();
        wave.moveTo(-32 + 32 * t, 64 - 72 * t);
        for (int i = 0; i < 7; i++) {
            wave.rQuadTo(4, -4, 8, 0);
            wave.rQuadTo(4, 4, 8, 0);
        }
        wave.lineTo(96, 66);
        wave.lineTo(-32, 66);
        wave.close();
        paint.setShader(fill);
        paint.setAlpha((int)(255 * Math.min(1, (1 - t) * 10)));
        canvas.drawPath(wave, paint);
        canvas.restore();
        postInvalidateOnAnimation();
    }
}
