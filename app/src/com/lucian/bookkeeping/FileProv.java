package com.lucian.bookkeeping;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.*;

public class FileProv extends ContentProvider {
    public boolean onCreate(){return true;}
    private File fileFor(Uri uri){
        return new File(getContext().getCacheDir(),uri.getLastPathSegment());
    }
    public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        int m=mode.contains("w")?ParcelFileDescriptor.MODE_WRITE_ONLY|ParcelFileDescriptor.MODE_CREATE|ParcelFileDescriptor.MODE_TRUNCATE
            :ParcelFileDescriptor.MODE_READ_ONLY;
        return ParcelFileDescriptor.open(fileFor(uri),m);
    }
    public String getType(Uri uri){return "image/jpeg";}
    public Cursor query(Uri uri,String[] p,String s,String[] a,String o){return null;}
    public Uri insert(Uri uri,ContentValues v){return null;}
    public int delete(Uri uri,String s,String[] a){return 0;}
    public int update(Uri uri,ContentValues v,String s,String[] a){return 0;}
}
