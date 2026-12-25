package com.selo.messenger;

import android.content.Context;
import android.os.Build;
import android.text.InputType;
import android.util.AttributeSet;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import com.getcapacitor.CapacitorWebView;

public class SeloSecureWebView extends CapacitorWebView {

    public SeloSecureWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        }
    }

    @Override
    public InputConnection onCreateInputConnection(EditorInfo outAttrs) {
        InputConnection ic = super.onCreateInputConnection(outAttrs);
        if (outAttrs != null) {
            // Bloqueia sugestões, autocorreção e aprendizado externo por padrão
            // para evitar coleta ou histórico no teclado do aparelho.
            int inputClass = outAttrs.inputType & InputType.TYPE_MASK_CLASS;
            if (inputClass == InputType.TYPE_CLASS_TEXT) {
                outAttrs.inputType &= ~(
                    InputType.TYPE_TEXT_FLAG_AUTO_CORRECT |
                    InputType.TYPE_TEXT_FLAG_AUTO_COMPLETE
                );
                outAttrs.inputType |= InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
            }

            // Ativa Modo Anônimo / Sem Aprendizado Personalizado (API 26+)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                outAttrs.imeOptions |= EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING;
            }
            outAttrs.imeOptions |= EditorInfo.IME_FLAG_NO_EXTRACT_UI;

            // Desativa microfone de ditado por voz no teclado para evitar envio de áudio para nuvem
            String currentPrivate = outAttrs.privateImeOptions;
            if (currentPrivate == null || currentPrivate.trim().isEmpty()) {
                outAttrs.privateImeOptions = "nm";
            } else if (!currentPrivate.contains("nm")) {
                outAttrs.privateImeOptions = currentPrivate + ",nm";
            }
        }
        return ic;
    }
}
