import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('deployment_policy', Path(__file__).with_name('check-deployment-policy.py'))
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


class DeploymentPolicyTests(unittest.TestCase):
    def fixture(self):
        return [{'Image': policy.IMAGES['gateway'], 'Config': {'Labels': {'com.docker.compose.project': 'zhiguang-contextforge',
                                       'com.docker.compose.service': 'gateway'},
                            'User': '10001:10001', 'Env': [f'{k}={v}' for k, v in policy.POLICY.items()] + ['SECRET=ignored']},
                 'HostConfig': {'Privileged': False, 'PortBindings': {'4444/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '4444'}]}},
                 'State': {'Health': {'Status': 'healthy'}}}]

    def test_privileged_or_mounted_gateway_rejected(self):
        for mutation in (lambda d: d['HostConfig'].update(Privileged=True),
                         lambda d: d['HostConfig'].update(PidMode='host'),
                         lambda d: d['HostConfig'].update(Devices=['fixture']),
                         lambda d: d.update(Mounts=[{'Destination': '/unapproved'}]),
                         lambda d: d['Config'].update(User='0:0')):
            data = self.fixture()
            mutation(data[0])
            self.assertEqual(policy.verify(data), ['gateway_runtime_limits'])

    def test_expected_image_tag_cannot_mask_wrong_running_image(self):
        data = self.fixture()
        data[0]['Config']['Image'] = 'zhiguang-contextforge-pinned:' + policy.IMAGES['gateway'].split(':')[1]
        data[0]['Image'] = 'sha256:' + 'f' * 64
        self.assertEqual(policy.verify(data), ['gateway_image'])

    def test_detects_duplicate_and_missing_policy_settings(self):
        data = self.fixture()
        self.assertEqual(policy.verify(data), [])
        data[0]['Config']['Env'].append('TRUST_PROXY_AUTH=true')
        data[0]['Config']['Env'].remove('CACHE_TYPE=memory')
        self.assertEqual(set(policy.verify(data)), {'TRUST_PROXY_AUTH', 'CACHE_TYPE'})

    def audit_fixture(self):
        project = 'zhiguang-contextforge'
        ordinary, internal = project + '_default', project + '_audit_only'
        gateway = self.fixture()[0]
        gateway.update(Id='gateway-fixture', NetworkSettings={'Networks': {ordinary: {}, internal: {}}})
        collector = {'Id': 'collector-fixture', 'Image': policy.IMAGES['collector'], 'Config': {'Labels': {'com.docker.compose.project': project,
                     'com.docker.compose.service': 'contextforge-audit'}}, 'State': {'Running': True},
                     'NetworkSettings': {'Networks': {internal: {}}}, 'HostConfig': {'Privileged': False,
                     'ReadonlyRootfs': True, 'CapDrop': ['ALL'], 'SecurityOpt': ['no-new-privileges:true']},
                     'Mounts': [{'Destination': '/var/audit', 'RW': True}, {'Destination': '/etc/otelcol/audit.yaml', 'RW': False}]}
        ingress = {'Image': policy.IMAGES['ingress'], 'Config': {'Labels': {'com.docker.compose.project': project + '-ingress', 'com.docker.compose.service': 'proxy'}},
                   'State': {'Running': True}, 'NetworkSettings': {'Networks': {ordinary: {}}}}
        network = {'Name': internal, 'Internal': True, 'Containers': {gateway['Id']: {}, collector['Id']: {}}}
        return dict(gateway=gateway, collector=collector, ingress=ingress, network=network)

    def test_audit_network_fails_on_extra_member_or_weakened_collector(self):
        fixture = self.audit_fixture()
        self.assertEqual(policy.verify_audit_network(fixture), [])
        fixture['network']['Containers']['unrelated-fixture'] = {}
        fixture['collector']['HostConfig']['ReadonlyRootfs'] = False
        fixture['collector']['Mounts'][1]['RW'] = True
        self.assertEqual(policy.verify_audit_network(fixture), ['audit_network_membership', 'collector_runtime_limits', 'collector_mounts'])

    def test_ingress_rejects_wrong_binding_log_limits_and_writable_mount(self):
        data = self.audit_fixture()
        expected = '100.64.1.2'
        host = {'PortBindings': {'9444/tcp': [{'HostIp': expected, 'HostPort': '9444'}]},
                'LogConfig': {'Type': 'json-file', 'Config': {'max-size': '5m', 'max-file': '3'}}}
        data['ingress'].update(HostConfig=host, Mounts=[{'Destination': '/pilot', 'RW': False}])
        self.assertEqual(policy.verify_audit_network(data, expected), [])
        host['PortBindings']['9444/tcp'][0]['HostIp'] = '0.0.0.0'
        host['LogConfig']['Config'].pop('max-file')
        data['ingress']['Mounts'][0]['RW'] = True
        self.assertEqual(policy.verify_audit_network(data, expected), ['ingress_private_port', 'ingress_log_rotation', 'ingress_mounts'])
        with self.assertRaises(ValueError):
            policy.verify_audit_network(data, '0.0.0.0')

    def test_detects_public_port_and_unhealthy_gateway(self):
        data = self.fixture()
        data[0]['HostConfig']['PortBindings']['4444/tcp'][0]['HostIp'] = '0.0.0.0'
        data[0]['State']['Health']['Status'] = 'unhealthy'
        self.assertEqual(policy.verify(data), ['loopback_port_binding', 'gateway_health'])
