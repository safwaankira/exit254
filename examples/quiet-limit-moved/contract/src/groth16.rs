use soroban_sdk::{
    contracttype,
    crypto::bls12_381::{Bls12381Fr, Bls12381G1Affine, Bls12381G2Affine},
    vec, Bytes, BytesN, Env, Vec, U256,
};

/// Field size. Larger numbers would be reduced silently by the host.
const FR_MODULUS_BE: [u8; 32] = [
    0x73, 0xed, 0xa7, 0x53, 0x29, 0x9d, 0x7d, 0x48, 0x33, 0x39, 0xd8, 0x08, 0x09, 0xa1, 0xd8, 0x05,
    0x53, 0xbd, 0xa4, 0x02, 0xff, 0xfe, 0x5b, 0xfe, 0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x01,
];

#[contracttype]
#[derive(Clone)]
pub struct VerifyingKey {
    pub alpha: BytesN<96>,
    pub beta: BytesN<192>,
    pub gamma: BytesN<192>,
    pub delta: BytesN<192>,
    pub ic: Vec<BytesN<96>>,
}

#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: BytesN<96>,
    pub b: BytesN<192>,
    pub c: BytesN<96>,
}

pub fn in_field(env: &Env, v: &U256) -> bool {
    *v < U256::from_be_bytes(env, &Bytes::from_array(env, &FR_MODULUS_BE))
}

pub fn verify(env: &Env, vk: &VerifyingKey, proof: &Proof, signals: &Vec<U256>) -> bool {
    if signals.len() + 1 != vk.ic.len() {
        return false;
    }
    let curve = env.crypto().bls12_381();
    let mut points: Vec<Bls12381G1Affine> = Vec::new(env);
    let mut scalars: Vec<Bls12381Fr> = Vec::new(env);
    for (i, s) in signals.iter().enumerate() {
        if !in_field(env, &s) {
            return false;
        }
        points.push_back(Bls12381G1Affine::from_bytes(vk.ic.get(i as u32 + 1).unwrap()));
        scalars.push_back(Bls12381Fr::from_u256(s));
    }
    let ic0 = Bls12381G1Affine::from_bytes(vk.ic.get(0).unwrap());
    let x = curve.g1_add(&ic0, &curve.g1_msm(points, scalars));
    curve.pairing_check(
        vec![
            env,
            -Bls12381G1Affine::from_bytes(proof.a.clone()),
            Bls12381G1Affine::from_bytes(vk.alpha.clone()),
            x,
            Bls12381G1Affine::from_bytes(proof.c.clone()),
        ],
        vec![
            env,
            Bls12381G2Affine::from_bytes(proof.b.clone()),
            Bls12381G2Affine::from_bytes(vk.beta.clone()),
            Bls12381G2Affine::from_bytes(vk.gamma.clone()),
            Bls12381G2Affine::from_bytes(vk.delta.clone()),
        ],
    )
}
