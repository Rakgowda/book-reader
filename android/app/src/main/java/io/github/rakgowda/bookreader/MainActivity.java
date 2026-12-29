package io.github.rakgowda.bookreader;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BookFilesPlugin.class); // finds the books on the device
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
