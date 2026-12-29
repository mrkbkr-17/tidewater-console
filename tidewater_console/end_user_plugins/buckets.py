"""Buckets and files, from Amazon S3."""

from .shape import EndUserPlugin, Switch, owners

DOWNLOAD = Switch("download", "Download files", "People can save a file to their computer.", frozenset({("POST", "files/download")}))
# files/upload/stop stays open: it clears the pieces of an upload that was on its way when an admin switched uploads off.
UPLOAD = Switch("upload", "Upload files", "People can add files, where AWS lets them.",
                frozenset({("POST", "files/upload/start"), ("PUT", "files/upload/part"), ("POST", "files/upload/finish")}))

PLUGIN = EndUserPlugin("bucket", "Buckets and files", "People see the buckets they can use, and open the files in them.", "s3", "Amazon S3",
                       (DOWNLOAD, UPLOAD, owners("Show who owns each bucket")), from_start=True)
