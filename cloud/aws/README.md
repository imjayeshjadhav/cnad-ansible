# AWS setup: three EC2 instances for LearnHub

This guide creates the infrastructure that `cloud/ansible/inventory.aws.ini` points at:
one web server, one database server and one worker, in one VPC. It takes about 20 minutes
in the AWS console. All three instances fit in the free tier (t3.micro or t2.micro).

## 1. Key pair

EC2 → **Key pairs** → *Create key pair* → name `learnhub-aws`, type ED25519, format `.pem`.
Copy the downloaded file into WSL and lock it down:

```bash
cp /mnt/c/Users/<you>/Downloads/learnhub-aws.pem ~/.ssh/learnhub-aws.pem
chmod 400 ~/.ssh/learnhub-aws.pem
```

## 2. Security groups (the network firewall)

Create three groups in the default VPC. Reference groups by **ID** rather than IP, so the
rules keep working when private addresses change.

| Group | Inbound rule | Source |
|---|---|---|
| `learnhub-web` | HTTP 80/tcp | `0.0.0.0/0` (public site) |
| | SSH 22/tcp | *My IP* (your control node) |
| `learnhub-db` | MySQL/Aurora 3306/tcp | `learnhub-web` security group |
| | MySQL/Aurora 3306/tcp | `learnhub-worker` security group |
| | SSH 22/tcp | *My IP* |
| `learnhub-worker` | SSH 22/tcp | *My IP* |

Leave outbound as *All traffic* (needed for `apt` and `pip`). The database is never
reachable from the internet. Ansible also enables UFW on each host as a second layer.

## 3. Launch the instances

EC2 → *Launch instance*, three times:

| Name | AMI | Type | Security group |
|---|---|---|---|
| `learnhub-web01` | Ubuntu Server 24.04 LTS (x86_64) | t3.micro | `learnhub-web` |
| `learnhub-db01` | Ubuntu Server 24.04 LTS | t3.micro | `learnhub-db` |
| `learnhub-worker01` | Ubuntu Server 24.04 LTS | t3.micro | `learnhub-worker` |

Use key pair `learnhub-aws`, keep *Auto-assign public IP* enabled, and use the same subnet for all three.
8 GB gp3 storage is enough.

## 4. Fill in the inventory

For each instance, copy its **Public IPv4** and **Private IPv4** into
`cloud/ansible/inventory.aws.ini`:

```ini
[webservers]
web01 ansible_host=<web public IP> private_ip=<web private IP>
```

Public IPs change when an instance is stopped and started. Allocate Elastic IPs if you need
fixed addresses (they are free while attached to a running instance).

## 5. Deploy

From WSL, in the repository root:

```bash
cd client && npm ci && npm run build && cd ..        # build the React client once
bash cloud/scripts/ansible.sh aws playbooks/ping.yml   # SSH + sudo on all three
bash cloud/scripts/ansible.sh aws playbooks/site.yml   # full deployment
bash cloud/scripts/ansible.sh aws playbooks/site.yml   # second run: changed=0 (idempotent)
```

Open `http://<web public IP>/`. The footer shows *Served by web01* and the database status.
Sign in to `/admin` with the username `admin` and the vault's admin password:

```bash
bash cloud/scripts/ansible.sh aws ansible web01 -m debug -a var=vault_admin_password
```

## 6. Keep the cost at zero

- Stop all three instances after each session. Stopped instances cost nothing apart from storage.
- Set a **billing alarm** (Billing → Budgets → zero-spend budget).
- After the evaluation, terminate the instances and delete the security groups and key pair.

## If a host is UNREACHABLE

See [`../ansible/docs/troubleshooting-unreachable.md`](../ansible/docs/troubleshooting-unreachable.md).
The usual causes on AWS are a changed public IP after a restart, or *My IP* in the security
group no longer matching your network.
