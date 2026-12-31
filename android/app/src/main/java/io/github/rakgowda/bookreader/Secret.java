package io.github.rakgowda.bookreader;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The reader's API key for Claude. It's encrypted with a key that Android keeps for this app and
 * never gives out, in a file that Android leaves out of its backups.
 */
final class Secret {
    private static final String KEYS = "AndroidKeyStore", ALIAS = "reader-secret", CIPHER = "AES/GCM/NoPadding";
    private static final int IV_BYTES = 12, TAG_BITS = 128;

    private Secret() {}

    private static File file(Context context) {
        return new File(context.getNoBackupFilesDir(), "claude-key");
    }

    /** The secret, or "" when there is none (or it can't be read any more). */
    static synchronized String read(Context context) {
        File file = file(context);
        if (!file.exists()) return "";
        try {
            byte[] kept = Files.readAllBytes(file.toPath());
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, kept, 0, IV_BYTES));
            return new String(cipher.doFinal(kept, IV_BYTES, kept.length - IV_BYTES), StandardCharsets.UTF_8);
        } catch (IOException | GeneralSecurityException | RuntimeException e) {
            file.delete();
            return "";
        }
    }

    /** Keeps the secret; "" forgets it. */
    static synchronized void write(Context context, String value) throws IOException, GeneralSecurityException {
        File file = file(context);
        if (value.isEmpty()) {
            Files.deleteIfExists(file.toPath());
            return;
        }
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] hidden = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), iv = cipher.getIV();
        byte[] kept = Arrays.copyOf(iv, iv.length + hidden.length);
        System.arraycopy(hidden, 0, kept, iv.length, hidden.length);
        Files.write(file.toPath(), kept);
    }

    private static Key key() throws GeneralSecurityException, IOException {
        KeyStore keys = KeyStore.getInstance(KEYS);
        keys.load(null);
        Key key = keys.getKey(ALIAS, null);
        if (key != null) return key;
        KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYS);
        maker.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return maker.generateKey();
    }
}
