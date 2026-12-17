"""Back up and update only the existing native plugin; no engine restart or DB writes."""
import sys,json,pathlib,subprocess,hashlib,datetime,os
if '--approved-media-lifecycle-plugin' not in sys.argv:raise SystemExit('Explicit lifecycle update required')
s=sys.stdin.buffer;line=s.readline()
if line!=b'AIA_PRIVATE_INPUT_V1\n':line=s.readline()
if line!=b'AIA_PRIVATE_INPUT_V1\n':raise SystemExit('Private framing failed')
p=json.load(s);root=pathlib.Path('/volume1/docker/aia-media-ecosystem');private=root/'.private'
if root.is_symlink() or root.stat().st_uid!=0 or root.stat().st_mode&0o777!=0o700:raise SystemExit('Private root differs')
os.umask(0o077)
body=p['bindings'].encode()
if hashlib.sha256(body).hexdigest()!=p['sha256']:raise SystemExit('Plugin checksum differs')
if b'function api_aia_media_delete_archived(' not in body:raise SystemExit('Lifecycle binding missing')
native='/var/www/html/filestore/plugins/aia_transfer/api/api_bindings.php'
checked=subprocess.run(['docker','exec','-i','resourcespace','php','-l'],input=body,capture_output=True,check=True)
before=json.loads(subprocess.check_output(['docker','inspect','resourcespace']))[0]
old=subprocess.check_output(['docker','exec','resourcespace','cat',native])
backup=private/('media-lifecycle-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
backup.mkdir(mode=0o700)
(backup/'api_bindings.php').write_bytes(old)
(backup/'resourcespace-config.php').write_bytes(pathlib.Path('/volume1/docker/resourcespace/config.php').read_bytes())
stage=root/'plugin/aia_transfer/api/api_bindings.php'
if not stage.is_file():raise SystemExit('Existing persistent plugin missing')
(backup/'staged-api_bindings.php').write_bytes(stage.read_bytes())
try:
 stage.write_bytes(body);stage.chmod(0o644)
 subprocess.run(['docker','cp',str(stage),'resourcespace:'+native],check=True,capture_output=True)
 subprocess.run(['docker','exec','resourcespace','php','-l',native],check=True,capture_output=True)
 actual=subprocess.check_output(['docker','exec','resourcespace','cat',native])
 if actual!=body:raise RuntimeError('Installed binding differs')
 after=json.loads(subprocess.check_output(['docker','inspect','resourcespace']))[0]
 if (before['Id'],before['State']['StartedAt'])!=(after['Id'],after['State']['StartedAt']):raise RuntimeError('Native engine changed')
except BaseException:
 stage.write_bytes((backup/'staged-api_bindings.php').read_bytes());stage.chmod(0o644)
 subprocess.run(['docker','cp',str(backup/'api_bindings.php'),'resourcespace:'+native],check=True,capture_output=True)
 subprocess.run(['docker','exec','resourcespace','chmod','644',native],check=True,capture_output=True)
 raise
report={'updated':True,'backup':str(backup),'oldSha256':hashlib.sha256(old).hexdigest(),'sha256':p['sha256'],'nativeEngineRestarted':False,'nativeDatabaseWritten':False}
(backup/'receipt.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
