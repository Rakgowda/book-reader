package io.github.rakgowda.bookreader;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BookFilesPlugin.class); // finds the books on the device
        registerPlugin(ReaderPlugin.class); // reads on with the screen off, says words, shares notes
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
