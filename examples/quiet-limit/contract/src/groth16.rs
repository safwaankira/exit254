use soroban_sdk::{
    contracttype,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    vec, Bytes, BytesN, Env, Vec, U256,
};

/// Field size. Larger numbers would be reduced silently by the host.
const FR_MODULUS_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

#[contracttype]
#[derive(Clone)]
pub struct VerifyingKey {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    pub ic: Vec<BytesN<64>>,
}

#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

pub fn in_field(env: &Env, v: &U256) -> bool {
    *v < U256::from_be_bytes(env, &Bytes::from_array(env, &FR_MODULUS_BE))
}

pub fn verify(env: &Env, vk: &VerifyingKey, proof: &Proof, signals: &Vec<U256>) -> bool {
    if signals.len() + 1 != vk.ic.len() {
        return false;
    }
    let curve = env.crypto().bn254();
    let mut points: Vec<Bn254G1Affine> = Vec::new(env);
    let mut scalars: Vec<Bn254Fr> = Vec::new(env);
    for (i, s) in signals.iter().enumerate() {
        if !in_field(env, &s) {
            return false;
        }
        points.push_back(Bn254G1Affine::from_bytes(vk.ic.get(i as u32 + 1).unwrap()));
        scalars.push_back(Bn254Fr::from_u256(s));
    }
    let ic0 = Bn254G1Affine::from_bytes(vk.ic.get(0).unwrap());
    let x = curve.g1_add(&ic0, &curve.g1_msm(points, scalars));
    curve.pairing_check(
        vec![
            env,
            -Bn254G1Affine::from_bytes(proof.a.clone()),
            Bn254G1Affine::from_bytes(vk.alpha.clone()),
            x,
            Bn254G1Affine::from_bytes(proof.c.clone()),
        ],
        vec![
            env,
            Bn254G2Affine::from_bytes(proof.b.clone()),
            Bn254G2Affine::from_bytes(vk.beta.clone()),
            Bn254G2Affine::from_bytes(vk.gamma.clone()),
            Bn254G2Affine::from_bytes(vk.delta.clone()),
        ],
    )
}
