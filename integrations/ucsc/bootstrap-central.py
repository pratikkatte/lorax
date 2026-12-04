"""Initialize a mirror's central schema and small public metadata tables only."""
import re
import subprocess
import urllib.request
from pathlib import Path

# The official mirror dump begins with empty schemas for local accounts/carts.
# Range-read just the header; never import public users' session contents.
url = 'https://hgdownload.soe.ucsc.edu/admin/hgcentral.sql'
with urllib.request.urlopen(urllib.request.Request(url, headers={'Range': 'bytes=0-65535'}), timeout=60) as response:
    header = response.read(65536).decode()
schemas = dict(re.findall(r'(CREATE TABLE IF NOT EXISTS `([^`]+)`[\s\S]*?;)', header))
statements = re.findall(r'CREATE TABLE IF NOT EXISTS `([^`]+)`[\s\S]*?;', header)
required = {'apiKeys', 'gbMembers', 'hubStatus', 'namedSessionDb', 'sessionDb', 'userDb'}
if not required.issubset(statements):
    raise RuntimeError('UCSC central dump header changed; required local cart schemas are missing.')
sql = '\n'.join(statement for statement, name in schemas.items() if name in required)
subprocess.run(['mysql', 'hgcentral'], input=sql.encode(), check=True)

schema_tables = 'asmAlias assemblyList blatServers clade dbDb defaultCart defaultDb gbNode genark genarkOrg genomeClade geoIpNode6 hubPublic hubSearchText liftOverChain quickLiftChain tableDescriptions targetDb'.split()
data_tables = 'asmAlias blatServers clade dbDb defaultCart defaultDb gbNode genomeClade hubPublic liftOverChain quickLiftChain tableDescriptions targetDb'.split()
base = ['mariadb-dump', '--no-defaults', '--host=genome-mysql.soe.ucsc.edu', '--user=genome', '--skip-lock-tables', '--skip-comments']
for flags, tables in [(['--no-data'], schema_tables), (['--no-create-info'], data_tables)]:
    result = subprocess.run(base + flags + ['hgcentral'] + tables, check=True, stdout=subprocess.PIPE, timeout=120)
    subprocess.run(['mysql', 'hgcentral'], input=result.stdout, check=True)
with Path(__file__).with_name('seed-public-hubs.sql').open('rb') as sql_file:
    subprocess.run(['mysql', 'hgcentral'], stdin=sql_file, check=True)
print('Imported UCSC central schemas and small metadata tables; omitted GenArk/search index data.', flush=True)
